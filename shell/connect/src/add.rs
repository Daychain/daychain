//! Adding a factory, one step at a time. The next step is decided here, so a screen cannot skip a check: a reply that does not fit the
//! step is refused, and a server's key and a sign-in are only kept once everything before them was right.

use std::path::PathBuf;
use tokio::time::Instant;

use crate::{
    bridge::{self, Door, Listed, Way},
    connection::Poke,
    connections::Connections,
    core::here_sign_in,
    factory_says::Me,
    keep::{help, Helped},
    line::{Device, JoinFailed, Joined, Line, Proven, Reached},
    names::mark,
    reason::{now, Reason},
    records::{ConnectionId, Place, Record},
    sign_ins::Secret,
    steps::{AddReply, AddStart, OwnProblem, Problem, Step},
    target::{goes, look, Goes, Looked},
    typed::{Address, Code, InviteLink, Target},
};

/// Where an attempt is. After a problem it stays where it was, so "go" does the same again.
#[derive(Clone, Debug, PartialEq)]
enum At {
    Target,
    Look,
    Compare,
    List,
    Choose,
    Reach,
    /// A link was looked at, and the person reads what it is for.
    Invited,
    Code,
    /// An owner has to say yes first. After that the same invite lets in.
    Approval,
    Known(ConnectionId),
    /// Everything was right, and it could not be written down yet.
    Save(Place),
    Over,
}

enum To {
    Here(PathBuf),
    Ssh(Target),
    Web(Address),
}

pub(crate) struct Attempt {
    to: To,
    at: At,
    /// The keys that count here are the app's own and the one that the person has just said yes to.
    way: Way,
    id: ConnectionId,
    /// Set when a connection that is in the list already gets a new sign-in, or another way.
    again: Option<Record>,
    login: Option<String>,
    /// How ssh calls the server in a list of keys.
    known_as: Option<String>,
    looked: Option<Looked>,
    listed: Vec<Listed>,
    factory: Option<Listed>,
    /// What the factory calls itself, where no server says it.
    said: Option<String>,
    /// The factory's key, from the first time that it proved it. Another one does not get the code.
    key: Option<String>,
    proven: Option<Proven>,
    /// What came with a link, or the code that an owner has to say yes to.
    invite: Option<Code>,
    /// What the code brought. It is held until it is saved, because the code works only once.
    secret: Option<Secret>,
}

enum Stop {
    Why(Problem),
    /// Something on this computer went wrong. A sentence for the person.
    Here(String),
}
impl From<Reason> for Stop {
    fn from(why: Reason) -> Self {
        Stop::Why(Problem::Reason(why))
    }
}

/// `None`: go on with the step that `at` names now.
type Next = Result<Option<Step>, Stop>;

const MISTAKE: &str = "This answer does not fit the step that adding a factory is at.";
const GONE: &str = "This factory is not in the list any more.";

fn own(why: OwnProblem) -> Step {
    Step::Problem {
        why: Problem::Own(why),
    }
}

impl Attempt {
    fn new(all: &Connections, to: To, at: At, again: Option<Record>) -> Self {
        let id = again.as_ref().map(|record| record.id.clone());
        Attempt {
            to,
            at,
            way: all.core.way.clone(),
            id: id.unwrap_or_else(ConnectionId::make),
            again,
            login: None,
            known_as: None,
            looked: None,
            listed: vec![],
            factory: None,
            said: None,
            key: None,
            proven: None,
            invite: None,
            secret: None,
        }
    }

    pub async fn start(all: &Connections, how: AddStart) -> Result<(Self, Step), String> {
        let mut attempt = match how {
            AddStart::Typed { typed } => {
                if let Some(link) = InviteLink::read(&typed) {
                    let to = Address {
                        host: link.host.clone(),
                        port: link.port,
                    };
                    let mut attempt = Attempt::new(all, To::Web(to), At::Reach, None);
                    // The link brings the key: nobody else who answers at that address gets anything.
                    attempt.key = Some(link.factory.clone());
                    attempt.invite = Some(link.into());
                    attempt
                } else if let Some(to) = Address::read(&typed) {
                    Attempt::new(all, To::Web(to), At::Reach, None)
                } else if let Some(to) = Target::read(&typed) {
                    return Ok(Self::target(all, to).await);
                } else {
                    let nowhere = Attempt::new(all, To::Here(PathBuf::new()), At::Over, None);
                    return Ok((nowhere, own(OwnProblem::NotAnAddress)));
                }
            }
            AddStart::Here { here: true } => {
                let home = all.core.settings.home.clone();
                Attempt::new(all, To::Here(home), At::Reach, None)
            }
            AddStart::Here { here: false } => return Err(MISTAKE.into()),
            AddStart::Again { again } => {
                let record = all.core.records.get(&again).ok_or(GONE)?;
                match record.place.clone() {
                    Place::Here { home } => {
                        Attempt::new(all, To::Here(home), At::Reach, Some(record))
                    }
                    Place::Ssh { to, factory } => {
                        let listed = Listed {
                            short: factory,
                            name: record.name.clone(),
                            can: Door::Open,
                        };
                        let goes = goes(&all.core.way, &to).await;
                        let mut attempt = Attempt::new(all, To::Ssh(to), At::Look, Some(record));
                        attempt.goes(goes.as_ref());
                        attempt.factory = Some(listed);
                        attempt
                    }
                    Place::Https { host, port } => {
                        let to = To::Web(Address { host, port });
                        Attempt::new(all, to, At::Reach, Some(record))
                    }
                }
            }
        };
        let step = attempt.drive(all).await?;
        Ok((attempt, step))
    }

    fn goes(&mut self, goes: Option<&Goes>) {
        self.login = goes.map(|g| g.login.clone());
        self.known_as = goes.map(|g| g.known_as.clone());
    }

    /// Where the name goes, before anybody is contacted.
    async fn target(all: &Connections, to: Target) -> (Self, Step) {
        let goes = goes(&all.core.way, &to).await;
        let mut attempt = Attempt::new(all, To::Ssh(to), At::Target, None);
        let Some(goes) = goes else {
            attempt.at = At::Over;
            return (attempt, own(OwnProblem::NotAnAddress));
        };
        attempt.goes(Some(&goes));
        let step = Step::Target {
            server: goes.server,
            login: goes.login,
            port: goes.port,
            through: goes.through,
        };
        (attempt, step)
    }

    pub async fn reply(&mut self, all: &Connections, reply: AddReply) -> Result<Step, String> {
        match (self.at.clone(), reply) {
            (At::Target, AddReply::Go { go: true }) => self.at = At::Look,
            // After a problem: the same step again.
            (At::Look | At::List | At::Reach | At::Save(_), AddReply::Go { go: true }) => {}
            (At::Compare, AddReply::KeyIsRight { key_is_right: true }) => {
                self.at = if self.again.is_some() {
                    At::Reach
                } else {
                    At::List
                };
            }
            (At::Choose, AddReply::Factory { factory }) => {
                let chosen = self.listed.iter().find(|f| f.short == factory);
                let chosen = chosen.ok_or(MISTAKE)?.clone();
                self.at = At::List;
                if let Err(why) = chosen.can.open() {
                    return Ok(problem(why));
                }
                self.factory = Some(chosen);
                self.at = At::Reach;
            }
            (At::Code, AddReply::Code { code }) => {
                let Some(code) = self.code_in(&code) else {
                    return Ok(own(OwnProblem::WrongCode));
                };
                return self.join_with(all, code).await;
            }
            (At::Invited | At::Approval, AddReply::Go { go: true }) => {
                let code = self.invite.take().ok_or(MISTAKE)?;
                return self.join_with(all, code).await;
            }
            (At::Known(id), AddReply::UseThisWay { use_this_way: true }) => {
                self.is_again(all.core.records.get(&id).ok_or(GONE)?);
                let next = self.place().and_then(|place| self.finish(all, place, None));
                return self.step_of(next);
            }
            _ => return Err(MISTAKE.into()),
        }
        self.drive(all).await
    }

    /// Goes on until a person has to say something.
    async fn drive(&mut self, all: &Connections) -> Result<Step, String> {
        loop {
            let began = Instant::now();
            let next = match self.at.clone() {
                At::Look => self.look(all).await,
                At::List => self.list().await,
                At::Reach => self.reach(all).await,
                At::Save(place) => self.finish(all, place, None),
                _ => Err(Stop::Here(MISTAKE.into())),
            };
            if let Err(Stop::Why(Problem::Reason(Reason::ServerSilent))) = next {
                self.way.unanswered(began);
            }
            match next {
                Ok(None) => {}
                other => return self.step_of(other),
            }
        }
    }

    fn step_of(&self, next: Next) -> Result<Step, String> {
        match next {
            Ok(Some(step)) => Ok(step),
            Ok(None) => Err(MISTAKE.into()),
            Err(Stop::Why(why)) => Ok(Step::Problem { why }),
            Err(Stop::Here(sentence)) => Err(sentence),
        }
    }

    fn target_of(&self) -> Result<&Target, Stop> {
        match &self.to {
            To::Ssh(to) => Ok(to),
            To::Here(_) | To::Web(_) => Err(Stop::Here(MISTAKE.into())),
        }
    }

    fn place(&self) -> Result<Place, Stop> {
        match (&self.to, &self.factory) {
            (To::Here(home), _) => Ok(Place::Here { home: home.clone() }),
            (To::Web(to), _) => Ok(Place::Https {
                host: to.host.clone(),
                port: to.port,
            }),
            (To::Ssh(to), Some(factory)) => Ok(Place::Ssh {
                to: to.clone(),
                factory: factory.short.clone(),
            }),
            _ => Err(Stop::Here(MISTAKE.into())),
        }
    }

    fn is_again(&mut self, record: Record) {
        self.id = record.id.clone();
        self.again = Some(record);
    }

    async fn look(&mut self, all: &Connections) -> Next {
        let to = self.target_of()?.clone();
        let looked = look(&self.way, &all.core.keys, &to, self.known_as.as_deref()).await?;
        let new = looked.new.as_ref().map(|new| new.key.clone());
        self.way.known = looked.copy.file().to_path_buf();
        self.looked = Some(looked);
        if let Some(key) = new {
            self.at = At::Compare;
            return Ok(Some(Step::CompareKey {
                server: to.server(),
                key_type: key.kind,
                fingerprint: key.fingerprint,
            }));
        }
        self.at = if self.again.is_some() {
            At::Reach
        } else {
            At::List
        };
        Ok(None)
    }

    async fn list(&mut self) -> Next {
        self.listed = bridge::list(&self.way, self.target_of()?).await?;
        if let [only] = &self.listed[..] {
            only.can.open()?;
            self.factory = Some(only.clone());
            self.at = At::Reach;
            return Ok(None);
        }
        self.at = At::Choose;
        Ok(Some(Step::Choose {
            factories: self.listed.clone(),
        }))
    }

    /// Reaches the factory and lets it prove who it is. Then this device either has a sign-in there, or needs a code.
    async fn reach(&mut self, all: &Connections) -> Next {
        let place = self.place()?;
        if let Place::Here { home } = &place {
            return self.reach_here(all, home.clone()).await;
        }
        let mut proven = self.prove(&place).await?;
        if let Some(step) = self.already_there(all, proven.key()) {
            return Ok(Some(step));
        }
        if let Some(again) = self.again.clone() {
            // Its sign-in may still be good, when only the server's key was missing here.
            match all.core.sign_in(&again) {
                Ok(secret) => match proven.sign_in(&secret).await {
                    Ok(_) => return self.finish(all, place, None),
                    Err(Reason::SignedOut) => proven = self.prove(&place).await?,
                    Err(why) => return Err(why.into()),
                },
                Err(Reason::SignedOut) => {}
                Err(why) => return Err(why.into()),
            }
        }
        if let Some(invite) = &self.invite {
            let looked = proven.look(invite).await;
            self.at = At::Code;
            let invited = match looked {
                Ok(invited) => invited,
                Err(JoinFailed::Reason(why)) => {
                    self.at = At::Reach;
                    return Err(why.into());
                }
                // A new link or a code can follow.
                Err(_) => {
                    self.proven = Some(proven);
                    self.invite = None;
                    return Err(Stop::Why(Problem::Own(OwnProblem::CodeEnded)));
                }
            };
            self.said = Some(invited.factory_name.clone());
            self.proven = Some(proven);
            self.at = At::Invited;
            return Ok(Some(Step::Invited {
                address: place.shown(),
                factory_name: self.name(),
                person: invited.person,
                role: invited.role,
                by: invited.by,
            }));
        }
        self.proven = Some(proven);
        self.at = At::Code;
        Ok(Some(Step::Code {
            factory_name: self.name(),
        }))
    }

    async fn prove(&mut self, place: &Place) -> Result<Proven, Reason> {
        let known = match &self.again {
            Some(record) => Some(record.factory.clone()),
            None => self.key.clone(),
        };
        let reached = Reached::over(place, &self.way).await?;
        let proven = reached.prove(known.as_deref()).await?;
        self.key = Some(proven.key().to_string());
        Ok(proven)
    }

    /// The same factory added twice becomes one line.
    fn already_there(&mut self, all: &Connections, key: &str) -> Option<Step> {
        if self.again.is_some() {
            return None;
        }
        let list = all.core.records.all();
        let record = list.into_iter().find(|r| r.factory == key)?;
        if all.why(&record.id) == Some(Reason::SignedOut) {
            // It waits for a code anyway, and gets the one that comes now.
            self.is_again(record);
            return None;
        }
        self.at = At::Known(record.id.clone());
        Some(Step::Known {
            connection: record.id,
        })
    }

    async fn reach_here(&mut self, all: &Connections, home: PathBuf) -> Next {
        let place = Place::Here { home: home.clone() };
        let mut helped = Helped::default();
        let (line, me) = loop {
            let signed_in = async {
                let proven = self.prove(&place).await?;
                let secret = here_sign_in(&home).ok_or(Reason::SignedOut)?;
                proven.sign_in(&secret).await
            };
            match signed_in.await {
                Ok(made) => break made,
                Err(why) => {
                    if let Some(why) = help(&all.core, &home, why, &mut helped).await {
                        return Err(why.into());
                    }
                }
            }
        };
        let list = all.core.records.all();
        let there = |r: &&Record| r.factory == me.factory.key;
        if let (None, Some(record)) = (&self.again, list.iter().find(there)) {
            if record.place != place {
                self.at = At::Known(record.id.clone());
                return Ok(Some(Step::Known {
                    connection: record.id.clone(),
                }));
            }
            self.is_again(record.clone());
        }
        self.finish(all, place, Some((line, me)))
    }

    async fn join(&mut self, all: &Connections, code: &Code) -> Next {
        let place = self.place()?;
        // Until it was used or refused a link stays: after a failure on the way it goes on from there.
        let came_by_link = matches!(self.at, At::Invited | At::Approval);
        self.invite = came_by_link.then(|| code.clone());
        if all.core.can_keep().is_err() {
            self.at = At::Reach;
            return Err(Stop::Why(Problem::Own(OwnProblem::NotSaved)));
        }
        // Finding the code can take a person minutes, and the line may be gone by then. The same factory has to answer again.
        let proven = match self.proven.take().filter(Proven::stands) {
            Some(proven) => proven,
            None => {
                self.at = At::Reach;
                self.prove(&place).await?
            }
        };
        let device = Device {
            name: &all.core.settings.device,
            login: self.login.as_deref(),
        };
        let joined = proven.join(code, &device).await;
        self.at = At::Code;
        match joined {
            Ok(Joined::In(secret)) => {
                // Should the line break right now, the connection makes a new one by itself. The sign-in is what must not be lost.
                let first = proven.sign_in(&secret).await.ok();
                self.secret = Some(secret);
                self.finish(all, place, first)
            }
            Ok(Joined::WaitsForOwner) => {
                self.at = At::Approval;
                self.proven = Some(proven);
                self.invite = Some(code.clone());
                Ok(Some(Step::Approval {
                    factory_name: self.name(),
                }))
            }
            Err(JoinFailed::Reason(why)) => {
                self.at = At::Reach;
                Err(why.into())
            }
            Err(failed) => {
                self.proven = Some(proven);
                self.invite = None;
                Err(Stop::Why(Problem::Own(match failed {
                    JoinFailed::WrongCode => OwnProblem::WrongCode,
                    _ => OwnProblem::CodeEnded,
                })))
            }
        }
    }

    /// Everything was right. Now it is written down. When that fails, "go" tries it again, and nothing has to be typed a second time.
    fn finish(&mut self, all: &Connections, place: Place, first: Option<(Line, Me)>) -> Next {
        if self.write_down(all, &place, first).is_err() {
            if self.again.is_none() {
                let _ = all.core.sign_ins.forget(&self.id);
            }
            self.at = At::Save(place);
            return Err(Stop::Why(Problem::Own(OwnProblem::NotSaved)));
        }
        self.at = At::Over;
        all.poke(&self.id, Poke::Try);
        Ok(Some(Step::Done {
            connection: self.id.clone(),
        }))
    }

    /// The sign-in, the server's key and the line in the list.
    fn write_down(
        &self,
        all: &Connections,
        place: &Place,
        first: Option<(Line, Me)>,
    ) -> Result<(), String> {
        if let Some(secret) = &self.secret {
            all.core.sign_ins.put(&self.id, secret)?;
        }
        self.trust(all, place.server().as_deref())?;
        if self.again.is_some() {
            return all.moves(&self.id, place.clone());
        }
        let said = first.as_ref().map(|(_, me)| me.factory.name.clone());
        let name = said.filter(|n| !n.is_empty()).unwrap_or(self.name());
        let list = all.core.records.all();
        let taken: Vec<_> = list.into_iter().map(|r| r.mark).collect();
        let made = Record {
            id: self.id.clone(),
            mark: mark(&name, &taken),
            name,
            place: place.clone(),
            factory: self.key.clone().ok_or(MISTAKE)?,
            person: None,
            added: now(),
            last_used: now(),
            off: false,
            last_seen: None,
        };
        all.begin(made, first)
    }

    fn trust(&self, all: &Connections, server: Option<&str>) -> Result<(), String> {
        let Some(server) = server else { return Ok(()) };
        let new = self.looked.as_ref().and_then(|l| l.new.as_ref());
        match (new, &self.known_as) {
            (Some(new), _) => all.core.keys.trust(server, new)?,
            (None, Some(known_as)) => all.core.keys.also(server, known_as)?,
            _ => {}
        }
        all.keys_changed();
        Ok(())
    }

    fn name(&self) -> String {
        let said = self.factory.as_ref().map(|f| f.name.clone());
        let said = said.or_else(|| self.said.clone());
        said.filter(|name| !name.is_empty())
            .unwrap_or_else(|| match &self.to {
                To::Web(to) => to.host.clone(),
                _ => "Daychain".into(),
            })
    }

    /// Twelve letters, or a link of the same factory: an owner gets one or the other to pass on.
    fn code_in(&self, typed: &str) -> Option<Code> {
        let link =
            || InviteLink::read(typed).filter(|link| Some(&link.factory) == self.key.as_ref());
        Code::read(typed).or_else(|| link().map(Code::from))
    }

    async fn join_with(&mut self, all: &Connections, code: Code) -> Result<Step, String> {
        let next = self.join(all, &code).await;
        self.step_of(next)
    }
}

fn problem(why: Reason) -> Step {
    Step::Problem {
        why: Problem::Reason(why),
    }
}
