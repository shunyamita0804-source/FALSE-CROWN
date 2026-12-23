import Capacitor
import UIKit

/// セーブを端末のファイルに置く（src/native/store.ts から呼ぶ）。
/// 1 つの名前につき 1 つのファイル。書きかけで落ちても前の中身が残るよう、別名で書いてから入れ替える（.atomic）。
/// Capacitor は呼ばれた順に 1 本の列で動かすので、書く順番は入れ替わらない。
/// Application Support は iCloud・パソコンへのバックアップの対象なので、機種変更で復元した時も残る。
@objc(SaveStorePlugin)
final class SaveStorePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SaveStorePlugin"
    let jsName = "SaveStore"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise)
    ]

    private func folder() throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let dir = base.appendingPathComponent("SaveData", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    /// 名前に / などが入っていてもファイル名にできる形にする
    private func file(_ key: String) throws -> URL {
        guard let name = key.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { throw CocoaError(.fileWriteInvalidFileName) }
        return try folder().appendingPathComponent(name)
    }

    @objc func load(_ call: CAPPluginCall) {
        do {
            var entries: [String: String] = [:]
            for url in try FileManager.default.contentsOfDirectory(at: folder(), includingPropertiesForKeys: nil) {
                // 1 つ読めなくても、残りは読む（セーブには控えがある）
                guard let key = url.lastPathComponent.removingPercentEncoding,
                      let text = try? String(contentsOf: url, encoding: .utf8) else { continue }
                entries[key] = text
            }
            call.resolve(["entries": entries])
        } catch {
            call.reject("load failed", nil, error)
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let value = call.getString("value") else {
            call.reject("key and value are required")
            return
        }
        do {
            try Data(value.utf8).write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            call.resolve()
        } catch {
            call.reject("write failed", nil, error)
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else {
            call.reject("key is required")
            return
        }
        do {
            let url = try file(key)
            if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
            call.resolve()
        } catch {
            call.reject("remove failed", nil, error)
        }
    }

    /// 自動ロックを止める・戻す（src/native/keepAwake.ts）
    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }
}
