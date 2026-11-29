# 制作・再利用の記録

画像制作は組み込み画像生成を使用しました。前室の背景は完成済みトイレ前室から再利用し、男女＋シャワーの案内板を透過画像で制作しました。男女内部は採用ラフを参照し、扉と使用中表示のない原画を制作しています。男女で構造・画風・照明が同じため共通画像として再利用しています。

個室の前後の床を独立して歩けるよう、原画の奥の壁面と床の深さ、乾湿の境界を局所編集しました。完成用の扉葉は別の透過画像として制作。開閉方式は壁内引き込みにして、原点と移動量を登録しました。使用中表示は完成済みトイレで制作したチェック／南京錠の透過PNGを再利用しています。

背景の分割は、新しい絵を描き直さず、同一原画を不重複の画素マスクに分ける方法です。全画面素材の基準は全て1280×720px、左上(0,0)。正式人物は既存の原本を同倍率で合成し、露出した人物は制作していません。

## 使用したプロンプトの要点

### 内部原画
Precise object edit based on approved FALSE CROWN shower rough. Keep exact room geometry, wood walls, cream stone floor, gold sconces, two rear suites, right towel shelf and return basket, lower-center exit and lighting. Remove both doors and occupancy displays. Behind each open portal provide actual deep dry changing floor at front and wet tiled shower floor at back, showerhead, mixer and drain, fixed opaque sidewalls, dry wall hook/towel. No baths, toilets, washbasins, people, labels, routes or exterior margins. Pocket doors added separately.

### 個室床の修正
Keep every feature outside the two openings fixed. Rear wall ends near normalized y140. Deep wet floor toward rear, cream dry changing floor toward front, boundary near y202, threshold y282. Both areas have independent usable standing positions. Do not move door frames, shared furniture, entry or camera.

### 扉葉
One opaque walnut door leaf on actual transparent background, matching approved inset molding and small gold handle on left. No frame, hinges, surroundings, shadows, occupancy display or lettering. Uninterrupted wood where display was. Same closed appearance, used as wall-pocket sliding leaf.

### 案内板
Two separate navy-gold plaques on actual transparency. Left: male pictogram, shower pictogram, exact 男性. Right: female pictogram, shower pictogram, exact 女性. Thin double gold rim, corner rivets, front view, no doors/walls/glow/checkerboard.

## 制作段階の区別

素材制作とオフライン確認を実施しました。ゲーム組み込み、実際のNPC制御、扉アニメーション、端末表示の検証は含みません。READMEとvalidation_report.jsonを参照してください。
