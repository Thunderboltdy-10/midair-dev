//! The same few functions under the names that a Java virtual machine looks for (languages/jvm/host/midair/Engine.java). Only what it always has is
//! used: texts go in as arrays of bytes and come out as arrays of bytes, the first of which is 1 if it went well.
use crate::{engine, open};
use jni_sys::{JNIEnv, JNI_TRUE, jboolean, jbyteArray, jclass, jlong};
use std::ptr;

/// # Safety
/// `env` and `a` come from the virtual machine.
unsafe fn given(env: *mut JNIEnv, a: jbyteArray) -> Vec<u8> { unsafe { let t = &**env; let n = t.GetArrayLength.unwrap()(env, a); let mut v = vec![0u8; n.max(0) as usize]; t.GetByteArrayRegion.unwrap()(env, a, 0, n, v.as_mut_ptr().cast()); v } }
/// # Safety
/// `env` comes from the virtual machine.
unsafe fn out<T: AsRef<[u8]>>(env: *mut JNIEnv, r: Result<T, String>) -> jbyteArray {
    let mut v = vec![r.is_ok() as u8]; match &r { Ok(b) => v.extend(b.as_ref()), Err(e) => v.extend(e.as_bytes()) }
    unsafe { let t = &**env; let a = t.NewByteArray.unwrap()(env, v.len() as i32); if !a.is_null() { t.SetByteArrayRegion.unwrap()(env, a, 0, v.len() as i32, v.as_ptr().cast()) } a }
}
/// # Safety
/// The virtual machine calls it. The same holds for all of them.
#[unsafe(no_mangle)] pub unsafe extern "system" fn Java_midair_Engine_open(env: *mut JNIEnv, _: jclass, json: jbyteArray) -> jbyteArray { unsafe { out(env, open(&given(env, json))) } }
/// # Safety
/// See above.
#[unsafe(no_mangle)] pub unsafe extern "system" fn Java_midair_Engine_read(env: *mut JNIEnv, _: jclass, next: jboolean, name: jbyteArray) -> jbyteArray { unsafe { let name = String::from_utf8_lossy(&given(env, name)).into_owned(); out(env, engine().ok_or("it is not open".into()).and_then(|e| e.read(next == JNI_TRUE, &name))) } }
/// # Safety
/// See above.
#[unsafe(no_mangle)] pub unsafe extern "system" fn Java_midair_Engine_begin(env: *mut JNIEnv, _: jclass, name: jbyteArray) -> jlong { let name = String::from_utf8_lossy(&unsafe { given(env, name) }).into_owned(); engine().map_or(-1, |e| e.begin(&name)) }
#[unsafe(no_mangle)] pub extern "system" fn Java_midair_Engine_more(_: *mut JNIEnv, _: jclass, job: jlong) { if let Some(e) = engine() { e.more(job) } }
#[unsafe(no_mangle)] pub extern "system" fn Java_midair_Engine_less(_: *mut JNIEnv, _: jclass, job: jlong) { if let Some(e) = engine() { e.less(job) } }
/// # Safety
/// See above.
#[unsafe(no_mangle)] pub unsafe extern "system" fn Java_midair_Engine_next(env: *mut JNIEnv, _: jclass) -> jbyteArray { match engine().and_then(|e| e.next()) { Some(s) => unsafe { out(env, Ok(s)) }, None => ptr::null_mut() } }
/// # Safety
/// See above.
#[unsafe(no_mangle)] pub unsafe extern "system" fn Java_midair_Engine_did(env: *mut JNIEnv, _: jclass, attempt: jlong, deed: jlong, ok: jboolean, why: jbyteArray) { let why = String::from_utf8_lossy(&unsafe { given(env, why) }).into_owned(); if let Some(e) = engine() { e.did(attempt as u64, deed as u64, ok == JNI_TRUE, &why) } }
