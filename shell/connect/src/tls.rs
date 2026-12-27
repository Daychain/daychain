//! The road to a factory by its address: TLS, and only with a certificate that this computer trusts for exactly that name. The service holds
//! no certificate of its own: a proxy in front of it does, or a private network. So the check of the system is what stands here, as for any
//! web address, and after it the factory still has to prove its own key.

use std::{
    io::{self, ErrorKind},
    net::IpAddr,
    sync::Arc,
    time::Duration,
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use hyper::header::HeaderValue;
use ring::digest::{digest, SHA256};
use rustls::{
    pki_types::{CertificateDer, ServerName},
    ClientConfig,
};
use tokio::{net::TcpStream, time::timeout};
use tokio_rustls::TlsConnector;

use crate::{reason::Reason, road::Opened, typed::web_name};

/// How the certificate of the other side is looked at. One for all roads, so that a second stream to the same server is quicker.
#[derive(Clone)]
pub(crate) struct Checks(Option<Arc<ClientConfig>>);

impl Checks {
    /// `besides`: certificates that count beside those of the system. The app gives none.
    pub fn new(besides: &[Vec<u8>]) -> Self {
        Self(Self::made(besides).ok())
    }

    fn made(besides: &[Vec<u8>]) -> Result<Arc<ClientConfig>, rustls::Error> {
        // It is said to be old because it knows no way that holds against a quantum computer. The other one brings a library in C that is
        // larger than this whole program, and everything else here counts with ring as well.
        #[allow(deprecated)]
        let crypto = Arc::new(rustls::crypto::ring::default_provider());
        let besides = besides
            .iter()
            .map(|one| CertificateDer::from(one.clone()).into_owned());
        let system =
            rustls_platform_verifier::Verifier::new_with_extra_roots(besides, crypto.clone())?;
        let mut config = ClientConfig::builder_with_provider(crypto)
            .with_safe_default_protocol_versions()?
            // The word is the library's for "not the list that comes with it". What checks here is the system.
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(system))
            .with_no_client_auth();
        config.alpn_protocols = vec![b"http/1.1".to_vec()];
        Ok(Arc::new(config))
    }
}

pub(crate) struct Tls {
    host: String,
    port: u16,
    name: ServerName<'static>,
    /// What a request asks for, and what a proxy with several factories behind it goes by.
    asks_for: HeaderValue,
    config: Arc<ClientConfig>,
    limit: Duration,
    online: fn() -> bool,
}

/// `studio.example.com`, `studio.example.com:8443`, `[::1]:8443`: as it stands in an address.
pub(crate) fn spelled(host: &str, port: u16) -> String {
    let host = match host.contains(':') {
        true => format!("[{host}]"),
        false => host.to_string(),
    };
    match port {
        443 => host,
        port => format!("{host}:{port}"),
    }
}

impl Tls {
    pub fn to(
        host: &str,
        port: u16,
        checks: &Checks,
        limit: Duration,
        online: fn() -> bool,
    ) -> Result<Self, Reason> {
        Ok(Self {
            name: ServerName::try_from(host.to_string()).map_err(|_| Reason::ServerSilent)?,
            asks_for: HeaderValue::from_str(&spelled(host, port))
                .map_err(|_| Reason::ServerSilent)?,
            host: host.to_string(),
            port,
            // Without the check of the system there is no road at all.
            config: checks.0.clone().ok_or(Reason::Certificate)?,
            limit,
            online,
        })
    }

    /// Nobody answers, or this computer has no network.
    pub fn silent(&self) -> Reason {
        if (self.online)() {
            Reason::ServerSilent
        } else {
            Reason::NoNetwork
        }
    }

    pub async fn open(&self) -> Result<Opened, Reason> {
        let whole = async {
            // It takes the addresses of a name one after the other.
            let stream = TcpStream::connect((self.host.as_str(), self.port))
                .await
                .map_err(|_| self.silent())?;
            let _ = stream.set_nodelay(true);
            let connector = TlsConnector::from(self.config.clone());
            connector
                .connect(self.name.clone(), stream)
                .await
                .map_err(|e| self.why(&e))
        };
        let stream = timeout(self.limit, whole)
            .await
            .unwrap_or_else(|_| Err(self.silent()))?;
        let shown = stream
            .get_ref()
            .1
            .peer_certificates()
            .and_then(<[_]>::first);
        Ok(Opened {
            certificate: shown.and_then(key_in),
            host: self.asks_for.clone(),
            stream: Box::new(stream),
        })
    }

    fn why(&self, failed: &io::Error) -> Reason {
        let said = failed
            .get_ref()
            .and_then(|inner| inner.downcast_ref::<rustls::Error>());
        match said {
            Some(rustls::Error::InvalidCertificate(_) | rustls::Error::NoCertificatesPresented) => {
                Reason::Certificate
            }
            // Something answers there, and it is no web server with a certificate.
            Some(_) => Reason::NoDaychain,
            None if failed.kind() == ErrorKind::UnexpectedEof => Reason::NoDaychain,
            None => self.silent(),
        }
    }
}

/// SHA-256 of the public key in a certificate, as a factory writes it that serves one itself.
fn key_in(certificate: &CertificateDer<'_>) -> Option<String> {
    let read = webpki::EndEntityCert::try_from(certificate).ok()?;
    let key = read.subject_public_key_info();
    Some(URL_SAFE_NO_PAD.encode(digest(&SHA256, key.as_ref())))
}

/// What may stand in the list of factories and in a link: a name as the web writes it, or an address in numbers.
pub(crate) fn is_host(host: &str) -> bool {
    web_name(host) || matches!(host.parse(), Ok(IpAddr::V6(_)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_names_of_the_web_are_hosts() {
        for good in [
            "studio.example.com",
            "localhost",
            "127.0.0.1",
            "::1",
            "a-b.nl",
        ] {
            assert!(is_host(good), "{good}");
        }
        for bad in [
            "",
            "-a",
            "a-",
            "A.nl",
            "a b",
            "a/b",
            "a\r\nx: y",
            "user@a",
            "a:1",
            "[::1]",
            "é.nl",
        ] {
            assert!(!is_host(bad), "{bad}");
        }
        assert_eq!(spelled("::1", 443), "[::1]");
        assert_eq!(spelled("a.nl", 8443), "a.nl:8443");
    }

    #[test]
    fn the_check_of_the_system_can_be_had() {
        assert!(Checks::new(&[]).0.is_some());
        assert!(Checks::new(&[b"no certificate".to_vec()]).0.is_none());
    }
}
