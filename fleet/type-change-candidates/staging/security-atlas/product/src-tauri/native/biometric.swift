import Foundation
import Security
import LocalAuthentication

let args = CommandLine.arguments
guard args.count == 3, UUID(uuidString: args[2]) != nil else { exit(2) }
let operation = args[1]
let base: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "local.soverain.security-atlas.biometric",
    kSecAttrAccount as String: args[2],
    kSecUseDataProtectionKeychain as String: true,
    kSecAttrSynchronizable as String: false
]
if operation == "store" {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard data.count == 32 else { exit(3) }
    var error: Unmanaged<CFError>?
    guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .biometryCurrentSet, &error) else { exit(4) }
    var query = base
    query[kSecAttrAccessControl as String] = access
    query[kSecValueData as String] = data
    guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { exit(5) }
} else if operation == "read" {
    let context = LAContext()
    context.localizedReason = "Unlock your local Security Atlas vault"
    var query = base
    query[kSecUseAuthenticationContext as String] = context
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data, data.count == 32 else { exit(6) }
    FileHandle.standardOutput.write(data)
} else if operation == "remove" {
    let status = SecItemDelete(base as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { exit(7) }
} else { exit(8) }
