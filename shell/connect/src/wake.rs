//! Notices that this computer slept or that its network changed, so that a line is looked at right then and not after its limits.

use std::{
    net::UdpSocket,
    time::{Duration, SystemTime},
};
use tokio::time::sleep;

const LOOK: Duration = Duration::from_secs(1);
/// A second that took this long was no second: the computer slept, or this program was stopped.
const GAP: Duration = Duration::from_secs(4);

/// Calls `woke` each time. Runs until it is dropped.
pub(crate) async fn watch(woke: impl Fn()) {
    let network = network::Changes::watch(network::NAME);
    let mut before = SystemTime::now();
    loop {
        sleep(LOOK).await;
        let now = SystemTime::now();
        // The clock can also be set back: that is no sleep.
        let slept = now.duration_since(before).is_ok_and(|d| d > GAP);
        before = now;
        if network.any() || slept {
            woke();
        }
    }
}

/// Whether this computer has a way to other networks. It asks the system for a route and sends nothing.
pub(crate) fn online() -> bool {
    // Addresses that are kept free for examples, so nobody has them.
    let ways = [("0.0.0.0:0", "192.0.2.1:9"), ("[::]:0", "[2001:db8::1]:9")];
    ways.iter()
        .any(|(from, to)| UdpSocket::bind(from).and_then(|s| s.connect(to)).is_ok())
}

#[cfg(target_os = "macos")]
mod network {
    use std::ffi::{c_char, c_int, CStr};

    /// The system posts this when an address, a route or the network itself changes.
    pub const NAME: &CStr = c"com.apple.system.config.network_change";

    extern "C" {
        fn notify_register_check(name: *const c_char, token: *mut c_int) -> u32;
        fn notify_check(token: c_int, changed: *mut c_int) -> u32;
        fn notify_cancel(token: c_int) -> u32;
    }

    pub struct Changes(Option<c_int>);

    impl Changes {
        pub fn watch(name: &CStr) -> Self {
            let mut token = 0;
            // SAFETY: the name ends with a zero byte, and `token` is written before it is used.
            let status = unsafe { notify_register_check(name.as_ptr(), &mut token) };
            let watching = Self((status == 0).then_some(token));
            // The first look always says yes.
            watching.any();
            watching
        }

        /// Whether there was one since the last look.
        pub fn any(&self) -> bool {
            let mut changed = 0;
            // SAFETY: the token is ours until it is dropped.
            self.0
                .is_some_and(|t| unsafe { notify_check(t, &mut changed) } == 0 && changed != 0)
        }
    }

    impl Drop for Changes {
        fn drop(&mut self) {
            if let Some(token) = self.0 {
                // SAFETY: as above, and it is not used after this.
                unsafe { notify_cancel(token) };
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        extern "C" {
            fn notify_post(name: *const c_char) -> u32;
        }

        /// With a name of its own, so nothing else on this computer hears it.
        #[test]
        fn a_change_is_noticed_once() {
            let name = std::ffi::CString::new(format!("daychain-spike.{}", std::process::id()));
            let name = name.unwrap();
            let changes = Changes::watch(&name);
            assert!(!changes.any());
            // SAFETY: the name ends with a zero byte.
            assert_eq!(unsafe { notify_post(name.as_ptr()) }, 0);
            // The system tells it a moment later.
            let soon = || {
                std::thread::sleep(std::time::Duration::from_millis(10));
                changes.any()
            };
            assert!((0..200).any(|_| soon()));
            assert!(!(0..20).any(|_| soon()));
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod network {
    pub const NAME: &std::ffi::CStr = c"";
    /// Not noticed on this system. A line is then found broken by its limits.
    pub struct Changes;
    impl Changes {
        pub fn watch(_: &std::ffi::CStr) -> Self {
            Self
        }
        pub fn any(&self) -> bool {
            false
        }
    }
}
