//! Mac-only Core-owned finite admission lifecycle. Pure state tests do not
//! manufacture authority: real route owns ModelProbe, MachineLease, ModelPermit.
use std::time::{Duration,Instant};
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum Terminal { Completed, Failed, Expired, Cancelled }
pub(super) struct Life { deadline:Instant, stage:u8, terminal:Option<Terminal> }
impl Life{
    pub fn new(deadline:Instant)->Self{Self{deadline,stage:0,terminal:None}}
    pub fn deadline(&self)->Instant{self.deadline}
    pub fn remaining(&self,now:Instant,cancelled:bool)->Result<Duration,&'static str>{
        if cancelled{return Err("PROVIDER_CANCELLED")}
        if self.terminal.is_some(){return Err("MODEL_PROBE_REQUEST_CONFLICT")}
        let d=self.deadline.checked_duration_since(now).ok_or("PROVIDER_TIMEOUT")?;
        if d.is_zero(){Err("PROVIDER_TIMEOUT")}else{Ok(d)}
    }
    pub fn advance(&mut self,next:u8,now:Instant,cancelled:bool)->Result<Duration,&'static str>{
        let left=self.remaining(now,cancelled)?;
        if !(1..=3).contains(&next)||self.stage.checked_add(1)!=Some(next){return Err("MODEL_PROBE_REQUEST_CONFLICT")}
        self.stage=next;Ok(left)
    }
    pub fn finish(&mut self,success:bool,now:Instant,cancelled:bool)->Result<Terminal,&'static str>{
        if self.terminal.is_some(){return Err("MODEL_PROBE_REQUEST_CONFLICT")}
        let outcome=if cancelled{Terminal::Cancelled}else if now>=self.deadline{Terminal::Expired}else if success&&self.stage==3{Terminal::Completed}else{Terminal::Failed};
        self.terminal=Some(outcome);Ok(outcome)
    }
}
#[cfg(test)]
mod tests{
use super::*;
#[test]fn single_ordered_authorization(){let t=Instant::now();let mut l=Life::new(t+Duration::from_secs(1));assert!(l.advance(2,t,false).is_err());assert!(l.advance(1,t,false).is_ok());assert!(l.advance(1,t,false).is_err());assert!(l.advance(2,t,false).is_ok());assert!(l.advance(3,t,false).is_ok());assert_eq!(l.finish(true,t,false),Ok(Terminal::Completed));assert!(l.finish(true,t,false).is_err())}
#[test]fn no_early_success(){let t=Instant::now();let mut l=Life::new(t+Duration::from_secs(1));assert_eq!(l.finish(true,t,false),Ok(Terminal::Failed));assert!(l.advance(1,t,false).is_err())}
#[test]fn expired_and_cancelled_dominate(){let t=Instant::now();let mut l=Life::new(t+Duration::from_millis(1));assert_eq!(l.advance(1,t+Duration::from_millis(2),false),Err("PROVIDER_TIMEOUT"));assert_eq!(l.finish(true,t+Duration::from_millis(2),false),Ok(Terminal::Expired));let mut l=Life::new(t+Duration::from_secs(1));assert_eq!(l.advance(1,t,true),Err("PROVIDER_CANCELLED"));assert_eq!(l.finish(true,t,true),Ok(Terminal::Cancelled))}
}
