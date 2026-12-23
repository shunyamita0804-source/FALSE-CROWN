import Capacitor
import UIKit

/// ゲームの画面。時刻などの帯を出さず、画面の下の端の操作は 1 回目をゲームに渡す（誤ってホームへ戻らないように）
final class GameViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SaveStorePlugin())
    }

    override var prefersStatusBarHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }
}
