//! A road to one factory: something that opens byte streams to its door. The rest of the library does not know which kind it is.

use hyper::header::HeaderValue;
use std::sync::Arc;
use tokio::{
    io::{AsyncRead, AsyncWrite},
    sync::watch,
};

use crate::{
    bridge::{reach, Bridge, Way},
    door::Door,
    http::DOOR_HOST,
    reason::Reason,
    records::Place,
    tls::Tls,
};

pub(crate) trait Stream: AsyncRead + AsyncWrite + Send + Unpin {}
impl<T: AsyncRead + AsyncWrite + Send + Unpin> Stream for T {}

/// A stream to the door of a factory, and what a request on it calls that door.
pub(crate) struct Opened {
    pub stream: Box<dyn Stream>,
    pub host: HeaderValue,
    /// The key in the certificate that was shown on the way, where there is one.
    pub certificate: Option<String>,
}

impl Opened {
    fn at_the_door(stream: impl Stream + 'static) -> Self {
        Self {
            stream: Box::new(stream),
            host: HeaderValue::from_static(DOOR_HOST),
            certificate: None,
        }
    }
}

/// Why a road ended. The first reason stays: what follows is only a consequence of it.
#[derive(Clone)]
pub(crate) struct Over(Arc<watch::Sender<Option<Reason>>>);

impl Over {
    pub fn new() -> Self {
        Self(Arc::new(watch::channel(None).0))
    }
    pub fn set(&self, why: Reason) {
        self.0.send_if_modified(|now| {
            let first = now.is_none();
            if first {
                *now = Some(why);
            }
            first
        });
    }
    pub fn why(&self) -> Option<Reason> {
        *self.0.borrow()
    }
    pub async fn wait(&self) -> Reason {
        let mut heard = self.0.subscribe();
        let why = heard.wait_for(Option::is_some).await;
        why.ok().and_then(|w| *w).unwrap_or(Reason::FactoryDown)
    }
}

enum Kind {
    Door(Door),
    Bridge(Bridge),
    Tls(Tls),
}

pub(crate) struct Road {
    kind: Kind,
    pub over: Over,
}

impl Road {
    /// The road is right when this succeeds: a private folder and the same user on this Mac, the known server key over SSH, a
    /// certificate that counts behind an address.
    pub async fn take(place: &Place, way: &Way) -> Result<Road, Reason> {
        let over = Over::new();
        let kind = match place {
            Place::Here { home } => {
                let door = Door::at(home, way.limits.connect);
                door.open().await?;
                Kind::Door(door)
            }
            Place::Ssh { to, factory } => {
                Kind::Bridge(reach(way, to, factory, over.clone()).await?)
            }
            Place::Https { host, port } => {
                let tls = Tls::to(host, *port, &way.checks, way.limits.connect, way.online)?;
                Kind::Tls(tls)
            }
        };
        Ok(Road { kind, over })
    }

    /// A stream to the factory's door, for one request.
    pub async fn open(&self) -> Result<Opened, Reason> {
        if let Some(why) = self.over.why() {
            return Err(why);
        }
        match &self.kind {
            Kind::Door(door) => Ok(Opened::at_the_door(door.open().await?)),
            Kind::Bridge(bridge) => match bridge.open() {
                Ok(channel) => Ok(Opened::at_the_door(channel)),
                Err(_) => Err(self.over.why().unwrap_or(Reason::ServerSilent)),
            },
            Kind::Tls(tls) => tls.open().await,
        }
    }

    /// Why a stream broke off or stayed silent, when the road itself does not say.
    pub fn broke(&self) -> Reason {
        self.over.why().unwrap_or(Reason::FactoryDown)
    }
    pub fn silent(&self) -> Reason {
        match (self.over.why(), &self.kind) {
            (Some(why), _) => why,
            (None, Kind::Door(_)) => Reason::FactoryDown,
            (None, Kind::Bridge(_)) => Reason::ServerSilent,
            (None, Kind::Tls(tls)) => tls.silent(),
        }
    }

    pub fn way(&self) -> &'static str {
        match self.kind {
            Kind::Door(_) => "here",
            Kind::Bridge(_) => "ssh",
            Kind::Tls(_) => "https",
        }
    }
}
