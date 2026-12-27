//! The checks before anything secret leaves this computer, in the order of docs/desktop-client.md, section 3.
//!
//! Each step is a type that only the step before it can make, so none can be skipped:
//! `Reached` (the road is right) → `Proven` (the factory proved who it is, and both speak one protocol) → `Line` (signed in).
//! Only `Proven` can send a code or a sign-in, and only a `Line` can make a call.

use hyper::{
    header::{HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE},
    Method, StatusCode,
};
use serde::Deserialize;
use serde_json::{json, value::RawValue};
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{OwnedSemaphorePermit, Semaphore},
    time::timeout,
};

use crate::{
    bridge::Way,
    factory_says::{error_code, Invited, Me, Summary},
    http::{self, Answer, Broke, Sent},
    identity::{agree, random, Identity, PROTOCOLS},
    limits::Limits,
    reason::Reason,
    records::Place,
    road::Road,
    sign_ins::Secret,
    typed::Code,
};

type Headers = Vec<(&'static str, HeaderValue)>;

const PROTOCOL: &str = "x-daychain-protocol";
const ACTION: &str = "x-daychain-action";
const SURFACE: &str = "x-daychain-surface";
#[cfg(test)]
pub(crate) const HEADERS: [&str; 3] = [PROTOCOL, ACTION, SURFACE];
/// Answers to the questions of this library itself are small.
const SMALL: usize = 256 * 1024;

struct Asked {
    status: StatusCode,
    answer: String,
    certificate: Option<String>,
}

/// Step 2. The road is right: a private folder and the same user, the known key of the server, or a certificate that counts.
pub(crate) struct Reached {
    road: Road,
    limits: Limits,
}

impl Reached {
    pub async fn over(place: &Place, way: &Way) -> Result<Reached, Reason> {
        Ok(Reached {
            road: Road::take(place, way).await?,
            limits: way.limits.clone(),
        })
    }

    /// Steps 3 and 4. `known` is the key that the app has stored for this factory. The first time there is none, and the key is taken
    /// from the road that was just checked.
    pub async fn prove(self, known: Option<&str>) -> Result<Proven, Reason> {
        let nonce = random(32);
        let question = json!({ "nonce": nonce }).to_string();
        let Asked {
            status,
            answer,
            certificate,
        } = self.ask(question).await?;
        // It did not try to prove anything: it is busy, or only just starting. A page that is not there is said by some other web server.
        if status != StatusCode::OK {
            return Err(match (status, &certificate) {
                (StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED, Some(_)) => {
                    Reason::NoDaychain
                }
                _ => Reason::FactoryDown,
            });
        }
        let said = Identity::read(&nonce, &answer).ok_or(Reason::NotProven)?;
        // A proof that names another certificate than the one on this road, or one where there is none, was made for somebody else and
        // passed on.
        if said.tls.is_some() && said.tls != certificate {
            return Err(Reason::NotProven);
        }
        if known.is_some_and(|known| known != said.key) {
            return Err(Reason::OtherFactory);
        }
        if said.moved {
            return Err(Reason::Moved);
        }
        let protocol = agree(PROTOCOLS, said.protocol)?;
        Ok(Proven {
            road: self.road,
            limits: self.limits,
            key: said.key,
            protocol,
        })
    }

    async fn ask(&self, question: String) -> Result<Asked, Reason> {
        let to = self.road.open().await?;
        let certificate = to.certificate.clone();
        let headers = vec![(CONTENT_TYPE.as_str(), json_type())];
        let (silent, sent) = (self.limits.read, Sent::default());
        let whole = async {
            let path = "/api/identity";
            let body = http::text(question);
            let answer = http::ask(to, Method::POST, path, headers, body, silent, &sent).await?;
            Ok((answer.status, answer.text(SMALL, silent).await?))
        };
        match timeout(self.limits.connect + silent, whole).await {
            Ok(Ok((status, answer))) => Ok(Asked {
                status,
                answer,
                certificate,
            }),
            Ok(Err(Broke::Cut)) => Err(self.road.broke()),
            Ok(Err(Broke::TooMuch | Broke::Nonsense)) => Err(Reason::NotProven),
            Ok(Err(Broke::Silent)) | Err(_) => Err(self.road.silent()),
        }
    }
}

/// Steps 3 and 4 are done. Only now something secret may be sent.
pub(crate) struct Proven {
    road: Road,
    limits: Limits,
    key: String,
    protocol: u32,
}

/// What this device says about itself when it joins.
pub(crate) struct Device<'a> {
    pub name: &'a str,
    pub login: Option<&'a str>,
}

pub(crate) enum JoinFailed {
    WrongCode,
    /// Used, too old, or five wrong tries. Also when the answer was lost: the code may be used up by then.
    CodeEnded,
    Reason(Reason),
}

pub(crate) enum Joined {
    In(Secret),
    WaitsForOwner,
}

impl Proven {
    pub fn key(&self) -> &str {
        &self.key
    }

    /// Whether the road still stands. A person may take minutes to type a code.
    pub fn stands(&self) -> bool {
        self.road.over.why().is_none()
    }

    /// What a link is for. Its secret goes along, and is not used up by that.
    pub async fn look(&self, code: &Code) -> Result<Invited, JoinFailed> {
        let body = json!({ "invite": code.invite, "secret": code.secret }).to_string();
        let mut headers = self.headers();
        headers.push((ACTION, value(&random(16))));
        let sent = Sent::default();
        let look = self.exchange(
            Method::POST,
            "/api/join/look",
            headers,
            Some(body),
            SMALL,
            &sent,
        );
        let (status, answer) = look.await.map_err(|e| JoinFailed::Reason(self.reason(e)))?;
        if status.is_success() {
            return Invited::read(&answer).ok_or(JoinFailed::Reason(Reason::FactoryDown));
        }
        Err(match status {
            _ if status.is_server_error() => JoinFailed::Reason(Reason::FactoryDown),
            _ => JoinFailed::CodeEnded,
        })
    }

    /// Step 5, the first time: a code for a sign-in of this device's own.
    pub async fn join(&self, code: &Code, device: &Device<'_>) -> Result<Joined, JoinFailed> {
        #[derive(Deserialize)]
        #[serde(tag = "state", rename_all = "kebab-case")]
        enum Said {
            In { token: String },
            WaitsForOwner,
        }
        let body = json!({
            "invite": code.invite,
            "secret": code.secret,
            "device": { "name": device.name, "surface": "desktop", "way": self.road.way(), "login": device.login },
        });
        let mut headers = self.headers();
        headers.push((ACTION, value(&random(16))));
        let sent = Sent::default();
        let join = self.exchange(
            Method::POST,
            "/api/join",
            headers,
            Some(body.to_string()),
            SMALL,
            &sent,
        );
        let (status, answer) = match join.await {
            Ok(answer) => answer,
            Err(_) if sent.any() => return Err(JoinFailed::CodeEnded),
            Err(broke) => return Err(JoinFailed::Reason(self.reason(broke))),
        };
        if status.is_success() {
            return match serde_json::from_str(&answer) {
                Ok(Said::In { token }) => match Secret::read(&token) {
                    Some(secret) => Ok(Joined::In(secret)),
                    None => Err(JoinFailed::Reason(Reason::FactoryDown)),
                },
                Ok(Said::WaitsForOwner) => Ok(Joined::WaitsForOwner),
                Err(_) => Err(JoinFailed::Reason(Reason::FactoryDown)),
            };
        }
        Err(match error_code(&answer).as_deref() {
            Some("wrong") => JoinFailed::WrongCode,
            Some("protocol") => JoinFailed::Reason(Reason::FactoryUpdating),
            _ if status.is_server_error() => JoinFailed::Reason(Reason::FactoryDown),
            _ => JoinFailed::CodeEnded,
        })
    }

    /// Steps 5 and 6: the sign-in, and who the factory says we are.
    pub async fn sign_in(self, secret: &Secret) -> Result<(Line, Me), Reason> {
        let mut line = Line {
            person: String::new(),
            turns: Arc::new(Semaphore::new(self.limits.open_calls)),
            bearer: value(&format!("Bearer {}", secret.0)),
            to: self,
        };
        let me = line.read("/api/me").await?;
        let me = Me::read(&me).ok_or(Reason::FactoryDown)?;
        if me.factory.key != line.to.key {
            return Err(Reason::NotProven);
        }
        line.person.clone_from(&me.person.id);
        Ok((line, me))
    }

    fn headers(&self) -> Headers {
        vec![
            (PROTOCOL, value(&self.protocol.to_string())),
            (SURFACE, HeaderValue::from_static("desktop")),
        ]
    }

    /// One call from beginning to end, within all limits of time and size.
    async fn exchange(
        &self,
        method: Method,
        path: &str,
        mut headers: Headers,
        body: Option<String>,
        most: usize,
        sent: &Sent,
    ) -> Result<(StatusCode, String), Failed> {
        let silent = self.silent(&method);
        let body = match body {
            Some(text) => {
                headers.push((CONTENT_TYPE.as_str(), json_type()));
                http::text(text)
            }
            None => http::nothing(),
        };
        let whole = async {
            let to = self.road.open().await.map_err(Failed::Road)?;
            let answer = http::ask(to, method, path, headers, body, silent, sent).await?;
            Ok((answer.status, answer.text(most, silent).await?))
        };
        tokio::select! {
            biased;
            done = timeout(self.limits.answer, whole) => done.unwrap_or(Err(Failed::Broke(Broke::Silent))),
            why = self.road.over.wait() => Err(Failed::Road(why)),
        }
    }

    fn silent(&self, method: &Method) -> Duration {
        if *method == Method::GET {
            self.limits.read
        } else {
            self.limits.write
        }
    }

    fn reason(&self, failed: Failed) -> Reason {
        match failed {
            Failed::Road(why) => why,
            Failed::Broke(Broke::Cut) => self.road.broke(),
            Failed::Broke(Broke::Silent) => self.road.silent(),
            Failed::Broke(Broke::TooMuch) => Reason::TooMuchData,
            // Something answers there, but it does not speak as a factory does.
            Failed::Broke(Broke::Nonsense) => Reason::FactoryDown,
        }
    }
}

pub(crate) enum Failed {
    /// The road could not be used, or ended meanwhile.
    Road(Reason),
    Broke(Broke),
}

impl From<Broke> for Failed {
    fn from(broke: Broke) -> Self {
        Failed::Broke(broke)
    }
}

/// All steps are done.
pub(crate) struct Line {
    to: Proven,
    bearer: HeaderValue,
    turns: Arc<Semaphore>,
    /// Who we are there.
    pub person: String,
}

/// A call without an answer. `sent`: something may have arrived.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct NoAnswer {
    pub sent: bool,
    /// `None`: it took too long, and the line itself still stands.
    pub why: Option<Reason>,
}

impl Line {
    fn headers(&self) -> Headers {
        let mut headers = self.to.headers();
        let mut bearer = self.bearer.clone();
        bearer.set_sensitive(true);
        headers.push((AUTHORIZATION.as_str(), bearer));
        headers
    }

    /// Makes a call that was checked before. What comes back is JSON.
    pub async fn call(
        &self,
        method: Method,
        path: &str,
        body: Option<String>,
        action: Option<&str>,
    ) -> Result<(u16, String), NoAnswer> {
        let sent = Sent::default();
        let lost = |sent, why| Err(NoAnswer { sent, why });
        let turn = timeout(self.to.silent(&method), self.turns.acquire()).await;
        let Ok(Ok(_turn)) = turn else {
            return lost(false, None);
        };
        let mut headers = self.headers();
        headers.extend(action.map(|a| (ACTION, value(a))));
        let most = self.to.limits.answer_bytes;
        let done = self.to.exchange(method, path, headers, body, most, &sent);
        let (status, answer) = match done.await {
            Ok(answer) => answer,
            Err(Failed::Broke(Broke::Silent)) => return lost(sent.any(), None),
            Err(failed) => {
                let cut = matches!(failed, Failed::Broke(Broke::Cut));
                let why = self.to.reason(failed);
                // One broken stream is not a broken line: the live stream tells whether it is.
                if !cut {
                    self.fail(why);
                }
                return lost(sent.any(), Some(why));
            }
        };
        if serde_json::from_str::<&RawValue>(&answer).is_err() {
            self.fail(Reason::FactoryDown);
            return lost(true, Some(Reason::FactoryDown));
        }
        let refused = match status {
            StatusCode::UNAUTHORIZED => Some(Reason::SignedOut),
            // It was replaced by another version meanwhile. Connecting again finds the protocol that both speak now.
            StatusCode::BAD_REQUEST if error_code(&answer).as_deref() == Some("protocol") => {
                Some(Reason::FactoryUpdating)
            }
            _ => None,
        };
        if let Some(why) = refused {
            self.fail(why);
            // It arrived and nothing was done.
            return lost(false, Some(why));
        }
        Ok((status.as_u16(), answer))
    }

    async fn read(&self, path: &str) -> Result<String, Reason> {
        match self.call(Method::GET, path, None, None).await {
            Ok((200, answer)) => Ok(answer),
            Ok(_) => Err(Reason::FactoryDown),
            Err(lost) => Err(lost.why.unwrap_or_else(|| self.to.road.silent())),
        }
    }

    pub async fn summary(&self) -> Result<Summary, Reason> {
        let answer = self.read("/api/summary").await?;
        Summary::read(&answer).ok_or(Reason::FactoryDown)
    }

    /// Whether the line still works, asked after this computer slept or its network changed.
    pub async fn check(&self) {
        match timeout(self.to.limits.check, self.summary()).await {
            Ok(Ok(_)) => {}
            Ok(Err(why)) => self.fail(why),
            Err(_) => self.fail(self.to.road.silent()),
        }
    }

    /// Opens a live stream.
    pub async fn events(&self, scope: &str, after: Option<u64>) -> Result<Answer, Reason> {
        let mut headers = self.headers();
        headers.push((
            ACCEPT.as_str(),
            HeaderValue::from_static("text/event-stream"),
        ));
        headers.extend(after.map(|id| ("last-event-id", HeaderValue::from(id))));
        let path = format!("/api/events?scope={scope}");
        let answer = self.open(
            Method::GET,
            &path,
            headers,
            http::nothing(),
            self.to.limits.read,
        );
        let answer = answer.await.map_err(|failed| self.reason(failed))?;
        let kind = answer.headers.get(CONTENT_TYPE).map(HeaderValue::as_bytes);
        match answer.status {
            StatusCode::OK if kind.is_some_and(|k| k.starts_with(b"text/event-stream")) => {
                Ok(answer)
            }
            StatusCode::UNAUTHORIZED => Err(Reason::SignedOut),
            _ => Err(Reason::FactoryDown),
        }
    }

    /// Sends a request whose answer is read piece by piece.
    pub async fn open(
        &self,
        method: Method,
        path: &str,
        headers: Headers,
        body: http::Body,
        silent: Duration,
    ) -> Result<Answer, Failed> {
        let to = self.to.road.open().await.map_err(Failed::Road)?;
        let sent = Sent::default();
        Ok(http::ask(to, method, path, headers, body, silent, &sent).await?)
    }

    /// Sends what a page wrote, and waits for the head of the answer.
    pub async fn send(
        &self,
        method: Method,
        path: &str,
        headers: Headers,
        body: http::Body,
        silent: Duration,
        sent: &Sent,
    ) -> Result<Answer, Failed> {
        let to = self.to.road.open().await.map_err(Failed::Road)?;
        Ok(http::ask(to, method, path, headers, body, silent, sent).await?)
    }

    /// One of the places for questions that are asked at the same time. None when the line is over.
    pub async fn turn(&self) -> Option<OwnedSemaphorePermit> {
        self.turns.clone().acquire_owned().await.ok()
    }

    /// What goes with the call of a page: who asks, and the protocol that this page speaks, where its address does not say it.
    pub fn page_headers(&self, protocol: Option<&'static str>) -> Headers {
        let mut headers = self.headers();
        headers.retain(|(name, _)| *name != PROTOCOL);
        headers.extend(protocol.map(|p| (PROTOCOL, HeaderValue::from_static(p))));
        headers
    }

    pub fn reason(&self, failed: impl Into<Failed>) -> Reason {
        self.to.reason(failed.into())
    }

    pub fn limits(&self) -> &Limits {
        &self.to.limits
    }

    /// Headers of a call that moves a file.
    pub fn file_headers(&self, length: Option<u64>) -> Headers {
        let mut headers = self.headers();
        headers.extend(length.map(|l| ("content-length", HeaderValue::from(l))));
        headers
    }

    /// This line is not used any more. Everything on it ends.
    pub fn fail(&self, why: Reason) {
        self.to.road.over.set(why);
    }

    /// Waits until the line is over.
    pub async fn over(&self) -> Reason {
        self.to.road.over.wait().await
    }
}

fn json_type() -> HeaderValue {
    HeaderValue::from_static("application/json")
}

/// Everything that comes here was checked to be plain letters, digits and marks.
fn value(text: &str) -> HeaderValue {
    HeaderValue::from_str(text).unwrap_or(HeaderValue::from_static(""))
}
