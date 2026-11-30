# 個室廊下 v1（生活棟 廊下、living_hallway）

2026-11-30 建物担当の納品 `FALSE_CROWN_private_corridor_v1` を取り込んだ（v0.55.2）。

- 部屋：32×18 マス（2048×1152）。背景は納品の background.png に、通路の上の梁（前景）を重ねて穴を埋めた 1 枚。梁は depth 1100 でもう一度描き、通路を歩く人より手前に出す。
- 扉：上の壁の 6 室（room0〜5、マス y=4、'up'）、下の壁の 6 室（room6〜11、マス y=9、'down'）。左のマスは maps.ts の BEDROOM_DOOR_X（扉の絵の中心に合わせた）。絵は props/corridor/private_room_NN_closed/open、furniture.json の door.pass で通る時だけ開く。
- 下の壁の扉は、絵は壁の外側の面にあるが、ゲームでは廊下（上の床）から下へ押して入る（前の廊下と同じ決まり）。下の壁の外側の左右の床は飾りで歩けない。
- リビング：下の中央の通路の奥（マス y=17、x=14〜17、'down'）。リビング側は今までどおり左の扉 from_hall。
- 当たり判定：花台・机・植木 3（furniture.json の colliders）。歩ける所は maps.ts の walk [[1,4,30,9],[13,10,18,17]]。
- 照明 18 灯（点いた絵）と光のにじみ（加算）は maps.ts の decals。消えた絵 wall_lamp_off も置いてあるが今は使わない。
- 使っていない物：background_extended.png（部屋が画面より大きいので要らない）。
- 確認：scripts/check-corridor.cjs（背景と層、12 室の扉の前まで歩く・自分の個室に入れて人の個室には入らない・持ち主は入れる・出ると扉の前、通路とリビングの往復、梁が手前）。
