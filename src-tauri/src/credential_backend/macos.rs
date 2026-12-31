//! macOS native product-model vault. No worker, OAuth or UI secret retrieval.
use super::{target, Vault, NativeVault};
use std::ffi::c_void;
use std::ptr;

const MAX: usize = 2560;
const SERVICE: &str = "ArcheAxis.Knowledge/product-model";
const BUNDLE_ID: &str = "com.archeaxis.workspace";
fn validate_access_group(value: Option<&str>) -> Result<&str,&'static str> {
    let value=value.ok_or("CREDENTIAL_KEYCHAIN_GROUP_UNCONFIGURED")?;
    let (prefix,bundle)=value.split_once('.').ok_or("CREDENTIAL_KEYCHAIN_GROUP_UNCONFIGURED")?;
    if prefix.len()!=10 || !prefix.bytes().all(|b|b.is_ascii_uppercase()||b.is_ascii_digit()) || bundle!=BUNDLE_ID {
        return Err("CREDENTIAL_KEYCHAIN_GROUP_UNCONFIGURED");
    }
    Ok(value)
}
const CANCELED: i32 = -128; // errSecUserCanceled
const AUTH_FAILED: i32 = -25293;
const NOT_FOUND: i32 = -25300;
const INTERACTION_NOT_ALLOWED: i32 = -25308;
const DUPLICATE: i32 = -25299;
#[derive(Clone, Copy)]
enum Operation { Write, Read, Delete }
fn status(code: i32, op: Operation) -> Result<(), &'static str> {
    match code {
        0 => Ok(()),
        CANCELED => Err("CREDENTIAL_CANCELLED"),
        AUTH_FAILED | INTERACTION_NOT_ALLOWED => Err("CREDENTIAL_ACCESS_DENIED"),
        DUPLICATE if matches!(op, Operation::Write) => Err("CREDENTIAL_REFERENCE_COLLISION"),
        NOT_FOUND if matches!(op, Operation::Read) => Err("CREDENTIAL_UNAVAILABLE"),
        _ => Err(match op {
            Operation::Write => "CREDENTIAL_WRITE_FAILED",
            Operation::Read => "CREDENTIAL_UNAVAILABLE",
            Operation::Delete => "CREDENTIAL_DELETE_FAILED",
        }),
    }
}
type Cf = *const c_void;
#[cfg_attr(target_os="macos", link(name="CoreFoundation", kind="framework"))]
unsafe extern "C" {
    static kCFBooleanTrue: Cf;
    static kCFBooleanFalse: Cf;
    static kCFTypeDictionaryKeyCallBacks: c_void;
    static kCFTypeDictionaryValueCallBacks: c_void;
    fn CFStringCreateWithBytes(a: Cf, bytes: *const u8, count: isize, encoding: u32, external: u8) -> Cf;
    fn CFDataCreate(a: Cf, bytes: *const u8, count: isize) -> Cf;
    fn CFDictionaryCreate(a: Cf, keys: *const Cf, values: *const Cf, count: isize, key_callbacks: Cf, value_callbacks: Cf) -> Cf;
    fn CFGetTypeID(value: Cf) -> usize;
    fn CFDataGetTypeID() -> usize;
    fn CFDataGetLength(data: Cf) -> isize;
    fn CFDataGetBytePtr(data: Cf) -> *const u8;
    fn CFRelease(value: Cf);
}
#[cfg_attr(target_os="macos", link(name="Security", kind="framework"))]
unsafe extern "C" {
    static kSecClass: Cf;
    static kSecClassGenericPassword: Cf;
    static kSecAttrService: Cf;
    static kSecAttrAccount: Cf;
    static kSecAttrAccessGroup: Cf;
    static kSecAttrSynchronizable: Cf;
    static kSecUseDataProtectionKeychain: Cf;
    static kSecAttrAccessible: Cf;
    static kSecAttrAccessibleWhenUnlockedThisDeviceOnly: Cf;
    static kSecValueData: Cf;
    static kSecReturnData: Cf;
    static kSecMatchLimit: Cf;
    static kSecMatchLimitOne: Cf;
    fn SecItemAdd(attributes: Cf, result: *mut Cf) -> i32;
    fn SecItemCopyMatching(query: Cf, result: *mut Cf) -> i32;
    fn SecItemDelete(query: Cf) -> i32;
}
struct Owned(Cf);
impl Owned {
    fn new(value: Cf) -> Result<Self,&'static str> {
        if value.is_null() { Err("CREDENTIAL_UNAVAILABLE") } else { Ok(Self(value)) }
    }
    fn string(value: &str) -> Result<Self,&'static str> {
        // kCFStringEncodingUTF8. Bounded product strings only.
        Self::new(unsafe { CFStringCreateWithBytes(ptr::null(),value.as_ptr(),value.len() as isize,0x08000100,0) })
    }
    fn data(value: &[u8]) -> Result<Self,&'static str> {
        Self::new(unsafe { CFDataCreate(ptr::null(),value.as_ptr(),value.len() as isize) })
    }
    fn dictionary(keys: &[Cf], values: &[Cf]) -> Result<Self,&'static str> {
        // Standard CFType callbacks preserve value equality and retain objects.
        Self::new(unsafe { CFDictionaryCreate(ptr::null(),keys.as_ptr(),values.as_ptr(),keys.len() as isize,&raw const kCFTypeDictionaryKeyCallBacks,&raw const kCFTypeDictionaryValueCallBacks) })
    }
}
impl Drop for Owned { fn drop(&mut self) { unsafe { CFRelease(self.0) } } }
fn with_query<T>(reference: &str, op: Operation, payload: Option<&[u8]>, f: impl FnOnce(Cf)->Result<T,&'static str>) -> Result<T,&'static str> {
    target(reference)?; // existing exact random product reference grammar; never enumerate.
    // Compile-time signed AppIdentifierPrefix + exact bundle ID. No runtime
    // caller-controlled group or default search across access groups.
    let group = Owned::string(validate_access_group(option_env!("AAOS_MAC_KEYCHAIN_ACCESS_GROUP"))?)?;
    let service = Owned::string(SERVICE)?;
    let account = Owned::string(reference)?;
    let data = payload.map(Owned::data).transpose()?;
    let (mut keys, mut values) = unsafe {
        (vec![kSecClass,kSecAttrService,kSecAttrAccount,kSecAttrAccessGroup,kSecAttrSynchronizable,kSecUseDataProtectionKeychain],
         vec![kSecClassGenericPassword,service.0,account.0,group.0,kCFBooleanFalse,kCFBooleanTrue])
    };
    // Explicit non-sync, device-only, unlocked, specific signed application access group.
    // Never fall back to file-based/"security" CLI or change Keychain ACL/global state.
    unsafe { match op {
        Operation::Write => {
            keys.extend([kSecAttrAccessible,kSecValueData]);
            values.extend([kSecAttrAccessibleWhenUnlockedThisDeviceOnly,data.as_ref().ok_or("CREDENTIAL_SIZE_INVALID")?.0]);
        }
        Operation::Read => {
            keys.extend([kSecReturnData,kSecMatchLimit]);
            values.extend([kCFBooleanTrue,kSecMatchLimitOne]);
        }
        Operation::Delete => {}
    }}
    let dict = Owned::dictionary(&keys,&values)?;
    f(dict.0)
}
impl Vault for NativeVault {
    fn write(&self, reference: &str, value: &[u8]) -> Result<(),&'static str> {
        if value.is_empty() || value.len()>MAX { return Err("CREDENTIAL_SIZE_INVALID"); }
        with_query(reference,Operation::Write,Some(value),|query| status(unsafe {SecItemAdd(query,ptr::null_mut())},Operation::Write))
    }
    fn read(&self, reference: &str) -> Result<Vec<u8>,&'static str> {
        with_query(reference,Operation::Read,None,|query| {
            let mut result = ptr::null();
            let code = unsafe { SecItemCopyMatching(query,&mut result) };
            let owned = if result.is_null() {None} else {Some(Owned(result))};
            status(code,Operation::Read)?;
            let item = owned.ok_or("CREDENTIAL_INVALID")?;
            // CF object is immutable and released when leaving this scope. Never expose
            // bytes to UI, logging, env or files. The trusted future consumer must zero its copy.
            unsafe {
                if CFGetTypeID(item.0)!=CFDataGetTypeID() {return Err("CREDENTIAL_INVALID");}
                let len=CFDataGetLength(item.0);
                let bytes=CFDataGetBytePtr(item.0);
                if len<=0 || len as usize>MAX || bytes.is_null() {return Err("CREDENTIAL_INVALID");}
                Ok(std::slice::from_raw_parts(bytes,len as usize).to_vec())
            }
        })
    }
    fn remove(&self, reference: &str)->Result<(),&'static str>{
        with_query(reference,Operation::Delete,None,|query|status(unsafe {SecItemDelete(query)},Operation::Delete))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn exact_group_does_not_accept_other_apps_or_wildcards(){
        assert_eq!(validate_access_group(Some("ABCD123456.com.archeaxis.workspace")),Ok("ABCD123456.com.archeaxis.workspace"));
        for group in [None,Some(""),Some("ABCD123456.other.application"),Some("ABCD123456.com.archeaxis.workspace.*"),Some("abcd123456.com.archeaxis.workspace"),Some("A.com.archeaxis.workspace")] {
            assert_eq!(validate_access_group(group),Err("CREDENTIAL_KEYCHAIN_GROUP_UNCONFIGURED"));
        }
    }
    #[test] fn exact_reference_rejects_other_names_and_traversal(){
        let legal="aak_cred_0123456789abcdef0123456789abcdef";
        assert!(target(legal).is_ok());
        for name in ["other-product","aak_cred_0123456789ABCDEF0123456789abcdef", "../aak_cred_0123456789abcdef0123456789abcdef","aak_cred_0123456789abcdef0123456789abcdef/other"]{
            assert_eq!(target(name),Err("CREDENTIAL_REFERENCE_INVALID"));
        }
    }
    #[test] fn status_never_turns_failure_into_success() {
        for op in [Operation::Write,Operation::Read,Operation::Delete] {
            assert_eq!(status(CANCELED,op),Err("CREDENTIAL_CANCELLED"));
            assert_eq!(status(AUTH_FAILED,op),Err("CREDENTIAL_ACCESS_DENIED"));
            assert_eq!(status(INTERACTION_NOT_ALLOWED,op),Err("CREDENTIAL_ACCESS_DENIED"));
            assert!(status(-34018,op).is_err()); // missing entitlement
            assert_eq!(status(0,op),Ok(()));
        }
        assert_eq!(status(DUPLICATE,Operation::Write),Err("CREDENTIAL_REFERENCE_COLLISION"));
        assert_eq!(status(NOT_FOUND,Operation::Read),Err("CREDENTIAL_UNAVAILABLE"));
        assert_eq!(status(NOT_FOUND,Operation::Delete),Err("CREDENTIAL_DELETE_FAILED"));
    }
}
