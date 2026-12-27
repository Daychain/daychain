// A key in the Secure Enclave of this Mac that signs only after macOS found out who sits there. Swift, because only CryptoKit gives such a key
// back as a block of bytes that an app without a paid signature can keep: what Security.framework offers for keeping one needs an entitlement
// (shell/README.md, "The yes from the app"). `person.rs` is the only caller. Nothing here decides anything or knows what is signed.

import CryptoKit
import Foundation
import LocalAuthentication

/// What went wrong, as a domain and a number that person.rs turns into words. 0 is good.
public typealias Fault = @convention(c) (UnsafePointer<CChar>, Int) -> Void

private func say(_ error: Error, _ fault: Fault) {
    let what = error as NSError
    what.domain.withCString { fault($0, what.code) }
}

private func put(_ data: Data, _ into: UnsafeMutablePointer<UInt8>, _ room: Int) -> Int {
    guard data.count <= room else { return 0 }
    data.copyBytes(to: into, count: data.count)
    return data.count
}

@_cdecl("daychain_person_can")
public func can() -> Bool { SecureEnclave.isAvailable }

/// Who may use the key: whoever macOS knows as the owner of this account, by finger, by watch or with the login password. What the Mac has not got
/// cannot be named when the key is made, and `userPresence` takes a finger that is added later.
private func access() throws -> SecAccessControl {
    var flags: SecAccessControlCreateFlags = [.privateKeyUsage, .userPresence]
    #if PLAYED
    // A test build. Its keys ask nobody, and person.rs plays the answer. No key of a real build is ever made like this.
    flags = [.privateKeyUsage]
    #else
    let look = LAContext()
    if look.canEvaluatePolicy(.deviceOwnerAuthenticationWithWatch, error: nil) {
        flags = [.privateKeyUsage, .devicePasscode, .or, .watch]
        if look.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) { flags.insert(.biometryAny) }
    }
    #endif
    var error: Unmanaged<CFError>?
    guard let made = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, flags, &error) else { throw error!.takeRetainedValue() as Error }
    return made
}

/// Makes a key. `blob` is a block that only this enclave can read, and `key` the public half: 65 bytes. Gives the length of the block, or 0.
@_cdecl("daychain_person_make")
public func make(_ blob: UnsafeMutablePointer<UInt8>, _ room: Int, _ key: UnsafeMutablePointer<UInt8>, _ fault: Fault) -> Int {
    do {
        let made = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access())
        guard put(made.publicKey.x963Representation, key, 65) == 65 else { return 0 }
        return put(made.dataRepresentation, blob, room)
    } catch {
        say(error, fault)
        return 0
    }
}

/// The public half of a kept key. False: this enclave does not know the block.
@_cdecl("daychain_person_key")
public func key(_ blob: UnsafePointer<UInt8>, _ length: Int, _ key: UnsafeMutablePointer<UInt8>) -> Bool {
    guard let kept = try? SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: Data(bytes: blob, count: length)) else { return false }
    return put(kept.publicKey.x963Representation, key, 65) == 65
}

/// One question to the person. `quiet`: macOS shows nothing and says no, for a test that wants to see that no.
@_cdecl("daychain_person_ask")
public func ask(_ quiet: Bool) -> UnsafeMutableRawPointer {
    let context = LAContext()
    context.interactionNotAllowed = quiet
    context.touchIDAuthenticationAllowableReuseDuration = 0
    return Unmanaged.passRetained(context).toOpaque()
}

/// Takes the question back. The window of macOS goes away, and `sign` ends with a no.
@_cdecl("daychain_person_stop")
public func stop(_ ask: UnsafeMutableRawPointer) { Unmanaged<LAContext>.fromOpaque(ask).takeUnretainedValue().invalidate() }

@_cdecl("daychain_person_free")
public func free(_ ask: UnsafeMutableRawPointer) { Unmanaged<LAContext>.fromOpaque(ask).release() }

/// Signs, and has macOS ask the person for it. Waits for the answer, so never on the main thread. Gives the length of the signature (DER), or 0.
@_cdecl("daychain_person_sign")
public func sign(_ ask: UnsafeMutableRawPointer, _ blob: UnsafePointer<UInt8>, _ length: Int, _ why: UnsafePointer<CChar>, _ text: UnsafePointer<UInt8>, _ size: Int, _ into: UnsafeMutablePointer<UInt8>, _ room: Int, _ fault: Fault) -> Int {
    let context = Unmanaged<LAContext>.fromOpaque(ask).takeUnretainedValue()
    context.localizedReason = String(cString: why)
    do {
        let kept = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: Data(bytes: blob, count: length), authenticationContext: context)
        return put(try kept.signature(for: Data(bytes: text, count: size)).derRepresentation, into, room)
    } catch {
        say(error, fault)
        return 0
    }
}
