//! Independent private guardian lifetime pipe; original stdin launch contract unchanged.
use std::{fs::File,io::{self,Read},os::{fd::FromRawFd,unix::fs::FileTypeExt},sync::{Arc,atomic::{AtomicBool,Ordering}},thread,time::Duration};
const F_GETFD:i32=1;const F_SETFD:i32=2;const F_GETFL:i32=3;const FD_CLOEXEC:i32=1;const O_ACCMODE:i32=3;const SIGKILL:i32=9;
unsafe extern "C"{fn fcntl(fd:i32,cmd:i32,...)->i32;fn getpid()->i32;fn getpgrp()->i32;fn kill(pid:i32,signal:i32)->i32;}
const ERROR:&str="CORE_LIFETIME_LEASE_UNCONFIRMED";pub(crate) const ENV:&str="ARCHEAXIS_CORE_LIFETIME_FD";
pub(crate) struct Lease{lost:Arc<AtomicBool>}
impl Lease{
 pub(crate) fn from_env()->Result<Option<Self>,&'static str>{let Some(value)=std::env::var_os(ENV)else{return Ok(None)};let fd=value.to_str().filter(|s|!s.is_empty()&&s.bytes().all(|c|c.is_ascii_digit())).and_then(|s|s.parse::<i32>().ok()).filter(|fd|*fd>=3).ok_or(ERROR)?;
 let pid=unsafe{getpid()};if pid<=1||unsafe{getpgrp()}!=pid{return Err(ERROR)}
 let flags=unsafe{fcntl(fd,F_GETFD)};let mode=unsafe{fcntl(fd,F_GETFL)};if flags<0||mode<0||mode&O_ACCMODE!=0||unsafe{fcntl(fd,F_SETFD,flags|FD_CLOEXEC)}<0{return Err(ERROR)}
 let mut pipe=unsafe{File::from_raw_fd(fd)};if !pipe.metadata().map_err(|_|ERROR)?.file_type().is_fifo(){return Err(ERROR)}
 let lost=Arc::new(AtomicBool::new(false));let monitor=lost.clone();thread::Builder::new().name("archeaxis-guardian-lease".into()).spawn(move||{let mut byte=[0u8;1];loop{match pipe.read(&mut byte){Err(e) if e.kind()==io::ErrorKind::Interrupted=>continue,_=>break}}monitor.store(true,Ordering::SeqCst);thread::sleep(Duration::from_secs(12));terminate_owned_group();}).map_err(|_|ERROR)?;Ok(Some(Self{lost}))}
 pub(crate) fn lost(&self)->bool{self.lost.load(Ordering::SeqCst)}pub(crate) fn flag(&self)->Arc<AtomicBool>{self.lost.clone()}
}
pub(crate) fn terminate_owned_group()->!{let pid=unsafe{getpid()};if pid>1&&unsafe{getpgrp()}==pid{let _=unsafe{kill(-pid,SIGKILL)};}std::process::exit(74)}
