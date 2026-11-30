# 個室廊下 v1（生活棟 廊下、living_hallway）

2026-11-30 建物担当の納品 `FALSE_CROWN_private_corridor_v1` を取り込んだ（v0.55.4）。

- 部屋：32×18 マス（2048×1152）。背景は納品の background.png に、通路の上の梁（前景）を重ねて穴を埋めた 1 枚。梁は depth 1100 でもう一度描き、通路を歩く人より手前に出す。
- 扉：上の壁の 6 室（room0〜5、マス y=4、'up'）、下の壁の 6 室（room6〜11、マス y=14、'up'。扉の絵が向いている下の左右の床から入る）。左のマスは maps.ts の BEDROOM_DOOR_X（扉の絵の中心に合わせた）。絵は props/corridor/private_room_NN_closed/open、furniture.json の door.pass で通る時だけ開く。
- 動線（2026-11-30 本人の実機の指摘で組み替え）：上の床 → 中央の通路を下る → 下の左右の床（307〜312 の扉）／通路の奥がリビング。前は下の扉に上の床から壁を越えて入っていて不自然だった。
- 名前の札：扉の上の真鍮の名札に貼る（maps.ts の plate、BEDROOM_PLATE。深さは扉の絵＋1 で人より奥）。人が札と扉の間に入らない。
- リビング：下の中央の通路の奥（マス y=17、x=14〜17、'down'）。リビング側は今までどおり左の扉 from_hall。
- 当たり判定：花台・机・植木 3（furniture.json の colliders）。歩ける所は maps.ts の walk（上の床、通路、下の左右の床、通路の脇の下の端）。
- 照明 18 灯（点いた絵）と光のにじみ（加算）は maps.ts の decals。消えた絵 wall_lamp_off も置いてあるが今は使わない。
- 使っていない物：background_extended.png（部屋が画面より大きいので要らない）。
- 確認：scripts/check-corridor.cjs（背景と層、12 室の扉の前まで歩く・自分の個室に入れて人の個室には入らない・持ち主は入れる・出ると扉の前、通路とリビングの往復、梁が手前）。
