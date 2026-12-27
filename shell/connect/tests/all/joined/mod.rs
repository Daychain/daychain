//! Both sides together: this library with this computer's own ssh, an sshd of the test's own on 127.0.0.1, the real bridge, and behind it
//! today's service of the project in factories that `server:install` has made. linux/test/joined says what of the service is a stand-in.
//! Nothing in ~/.ssh is read, and nobody else can log in. It needs Bun and a folder with linux/ and server/ side by side:
//! DAYCHAIN_LINUX=/a/copy/of/linux cargo test -- --ignored joined::

mod adding;
mod comes_back;
mod keys;
mod lab;
mod mix;
mod times;
