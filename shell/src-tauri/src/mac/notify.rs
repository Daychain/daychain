//! Messages of the system. They have a title, a line and a text, and a click opens something. They have no buttons and no answer field.

use std::sync::OnceLock;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject, NSObjectProtocol};
use objc2::{class, define_class, msg_send, AnyThread, DefinedClass};
use objc2_foundation::{NSArray, NSDictionary, NSString};
use serde::Serialize;

use crate::items::Item;
use crate::notices::Message;

// UserNotifications has a binding package of its own, which would be a new one. These few calls do not need it.
#[link(name = "UserNotifications", kind = "framework")]
extern "C" {}

/// Banner, sound, and an entry in the list of the system.
const ASKED: usize = (1 << 1) | (1 << 2);
/// The same for a message that comes while the app is active: sound, list and banner.
const SHOWN: usize = (1 << 1) | (1 << 3) | (1 << 4);
const CLICKED: &str = "com.apple.UNNotificationDefaultActionIdentifier";
const OPEN: &str = "open";

/// Whether the person lets the app call.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    Allowed,
    Refused,
    NotAsked,
    /// Not started as an app, so there are none.
    None,
}

type OnOpen = Box<dyn Fn(Item) + Send + Sync>;

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and this class has no Drop.
    #[unsafe(super(NSObject))]
    #[ivars = OnOpen]
    struct Clicks;

    unsafe impl NSObjectProtocol for Clicks {}

    /// The two methods of UNUserNotificationCenterDelegate that count.
    impl Clicks {
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(&self, _center: &AnyObject, _notification: &AnyObject, done: &DynBlock<dyn Fn(usize)>) {
            // Without this, macOS keeps a message to itself while the app is active, also when all its windows are closed.
            // Whether there is one at all was decided in notices.rs.
            done.call((SHOWN,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn did_receive(&self, _center: &AnyObject, response: &AnyObject, done: &DynBlock<dyn Fn()>) {
            if let Some(item) = clicked(response) {
                (self.ivars())(item);
            }
            done.call(());
        }
    }
);

/// What the message was about. The words of the message itself are not looked at.
fn clicked(response: &AnyObject) -> Option<Item> {
    // SAFETY: a UNNotificationResponse has these getters, with these types.
    let (action, info) = unsafe {
        let action: Retained<NSString> = msg_send![response, actionIdentifier];
        let notification: Retained<AnyObject> = msg_send![response, notification];
        let request: Retained<AnyObject> = msg_send![&*notification, request];
        let content: Retained<AnyObject> = msg_send![&*request, content];
        let info: Retained<NSDictionary> = msg_send![&*content, userInfo];
        (action, info)
    };
    if action.to_string() != CLICKED {
        return None;
    }
    let open = info.objectForKey(&NSString::from_str(OPEN))?.downcast::<NSString>().ok()?;
    serde_json::from_str::<Item>(&open.to_string()).ok().filter(|item| item.check().is_ok())
}

fn center() -> Option<Retained<AnyObject>> {
    // SAFETY: the class and its one instance exist since macOS 10.14. Outside a bundle this call ends the program, so it is not made.
    super::in_bundle().then(|| unsafe { msg_send![class!(UNUserNotificationCenter), currentNotificationCenter] })
}

/// Before the app has finished starting, or the click that started it is lost.
pub fn listen(on_open: OnOpen) {
    // The center holds its delegate weakly, so this program holds it.
    static DELEGATE: OnceLock<Retained<Clicks>> = OnceLock::new();
    let Some(center) = center() else { return };
    let delegate = DELEGATE.get_or_init(|| {
        let this = Clicks::alloc().set_ivars(on_open);
        // SAFETY: plain init of NSObject.
        unsafe { msg_send![super(this), init] }
    });
    // SAFETY: the object answers to the methods of the protocol that it implements, and lives as long as the program.
    let _: () = unsafe { msg_send![&*center, setDelegate: &**delegate] };
}

pub fn permission(answer: impl Fn(Permission) + Send + 'static) {
    let Some(center) = center() else { return answer(Permission::None) };
    let read = RcBlock::new(move |settings: *mut AnyObject| {
        // SAFETY: the system gives a UNNotificationSettings, which has this getter.
        let status: isize = unsafe { msg_send![settings, authorizationStatus] };
        answer(match status {
            0 => Permission::NotAsked,
            1 => Permission::Refused,
            _ => Permission::Allowed,
        });
    });
    // SAFETY: the block has the form that the method names, and is copied by it.
    let _: () = unsafe { msg_send![&*center, getNotificationSettingsWithCompletionHandler: &*read] };
}

/// The system asks the person the first time. Later it only answers with what was said then.
pub fn ask(answer: impl Fn(Permission) + Send + 'static) {
    let Some(center) = center() else { return answer(Permission::None) };
    let read = RcBlock::new(move |yes: Bool, _error: *mut AnyObject| {
        answer(if yes.as_bool() { Permission::Allowed } else { Permission::Refused });
    });
    // SAFETY: as above.
    let _: () = unsafe { msg_send![&*center, requestAuthorizationWithOptions: ASKED, completionHandler: &*read] };
}

/// Shows the message, when the person allows it. `done` hears whether macOS took it, or why not, on any thread.
pub fn show(message: &Message, done: impl Fn(Result<(), String>) + Send + 'static) {
    let Some(center) = center() else { return done(Err("this was not started as an app".into())) };
    let open = serde_json::to_string(&message.open).unwrap_or_default();
    let text = |text: &str| NSString::from_str(text);
    // SAFETY: UNMutableNotificationContent and UNNotificationRequest have these methods with these types. The dictionary holds
    // only strings, as `userInfo` demands.
    unsafe {
        let content: Retained<AnyObject> = msg_send![class!(UNMutableNotificationContent), new];
        let _: () = msg_send![&*content, setTitle: &*text(&message.title)];
        let _: () = msg_send![&*content, setSubtitle: &*text(&message.subtitle)];
        let _: () = msg_send![&*content, setBody: &*text(&message.body)];
        let _: () = msg_send![&*content, setThreadIdentifier: &*text(message.open.factory.as_deref().unwrap_or("all"))];
        let info = NSDictionary::from_slices(&[&*text(OPEN)], &[&*text(&open)]);
        let _: () = msg_send![&*content, setUserInfo: &*info];
        if message.sound {
            let sound: Retained<AnyObject> = msg_send![class!(UNNotificationSound), defaultSound];
            let _: () = msg_send![&*content, setSound: &*sound];
        }
        let nothing: Option<&AnyObject> = None;
        let request: Retained<AnyObject> =
            msg_send![class!(UNNotificationRequest), requestWithIdentifier: &*text(&message.id), content: &*content, trigger: nothing];
        let done = RcBlock::new(move |error: *mut objc2_foundation::NSError| {
            done(error.as_ref().map_or(Ok(()), |error| Err(error.localizedDescription().to_string())));
        });
        let _: () = msg_send![&*center, addNotificationRequest: &*request, withCompletionHandler: &*done];
    }
}

/// Takes messages out of the list of the system.
pub fn take_back(ids: &[String]) {
    let Some(center) = center().filter(|_| !ids.is_empty()) else { return };
    let ids: Vec<_> = ids.iter().map(|id| NSString::from_str(id)).collect();
    let ids = NSArray::from_retained_slice(&ids);
    // SAFETY: the method takes an array of strings.
    let _: () = unsafe { msg_send![&*center, removeDeliveredNotificationsWithIdentifiers: &*ids] };
}
