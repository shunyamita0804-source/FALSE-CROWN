import json, csv, os, sys
D=json.load(open(sys.argv[1],encoding='utf-8')); OUT=sys.argv[2]
rows, gen = D['rows'], D['gen']
names={'npc_02_kanzaki':'レオン','npc_03_kurose':'ココ','npc_04_mido':'リチャード','npc_05_shiraishi':'クロエ','npc_06_kiryu':'マイク','npc_07_tachibana':'ダニー','npc_08_dojima':'ヴィクター','npc_09_asahina':'エミリー','npc_10_kujo':'フェリックス','npc_11_kisaragi':'ロザリー','npc_12_kuze':'アルバート','npc_15_helena':'ヘレナ'}
EXPR=['normal','smile','anger','sad','surprise','think','wary','smirk']
EXJ={'normal':'ふつう','smile':'笑顔','anger':'怒り','sad':'悲しみ','surprise':'驚き','think':'考える','wary':'警戒','smirk':'含み笑い'}
G={
'npc_02_kanzaki':['……なるほど。','ふっ……悪くないですね。','……それは、論理的ではありません。','……そうですか。','……え？ 計算外です。','……少し、考えさせてください。','……根拠は、ありますか。','……ふっ。予想どおりです。'],
'npc_03_kurose':['はい、そうですね！','えへへ、うれしいです！','もう、ひどいですよ！','……そうなんですね。','えっ、うそ！？','うーん……どうしよう。','……あの、それって本当ですか？','ふふっ、内緒です。'],
'npc_04_mido':['ふむ。','悪くない。','……ふざけるな。','……そうか。','……何だと？','……考えておこう。','……何が狙いだ。','ふっ、話にならんな。'],
'npc_05_shiraishi':['ええ、そうですね。','ふふ、素敵ですね。','……それは、困ります。','……そうでしたか。','えっ……そうなんですか？','うーん……興味深いですね。','……少し、気になりますね。','ふふっ、見えてますよ。'],
'npc_06_kiryu':['おう。','へへっ、いいじゃん。','はあ！？ ふざけんなよ！','……マジか。','うおっ、マジで！？','んー……どうすっかな。','……何だよ、それ。','へっ、ちょろいな。'],
'npc_07_tachibana':['おっ、なるほどね！','あっはっは！ 最高！','ちょ、ちょっと待ってよ！','……えぇ、そんなぁ。','えーっ！？ うそでしょ！？','うーん、どうしよっかなー。','……え、何か怖いんだけど。','へへっ、うまいこと言った？'],
'npc_08_dojima':['……ああ。','ふっ、そうか。','……いい加減にしろ。','……そうか。','……何？','……ふむ。','……怪しいな。','ふん、甘いな。'],
'npc_09_asahina':['うん！','えへへっ、やったぁ！','もう、ひどいよぉ！','……そっかぁ。','えっ、えええ！？','うーん……むずかしいなぁ。','……え、ほんとに？','えへへ、ないしょ！'],
'npc_10_kujo':['……ああ。','ふっ、いいね。','……なめるなよ。','……そうかい。','……へえ、驚いた。','さて、どうするかね。','……何を企んでる。','くくっ、面白い。'],
'npc_11_kisaragi':['ええ、そうね。','ふふっ、素敵。','……あら、失礼ね。','……そう。残念だわ。','あら……驚いた。','そうねぇ……。','……あら、何のつもり？','ふふっ、かわいいのね。'],
'npc_12_kuze':['うむ、そうだね。','はっはっは、愉快だ。','……それは感心せんな。','……そうか。寂しいね。','おや、これは驚いた。','ふむ……どうしたものか。','……君、何を考えているのかね。','ふふ、若いね。'],
'npc_15_helena':['……そう。','……ふっ。悪くないわ。','……なに、あなた。','……そう。残念ね。','……え？ 想定外ね。','……少し待って。','……根拠は？','……当然よ。'],
}
os.makedirs(OUT,exist_ok=True)
def chunks(texts, limit=2400):
    out=[]; cur=[]; n=0
    for t in texts:
        if cur and n+len(t)>limit: out.append(cur); cur=[]; n=0
        cur.append(t); n+=len(t)+2
    if cur: out.append(cur)
    return out
summary=[]; sizes=[]; LIMIT=int(os.environ.get('LIMIT','2400'))
for c,nm in names.items():
    d=os.path.join(OUT,nm); os.makedirs(d,exist_ok=True)
    R=rows[c]
    groups=[('A','A_自己紹介の反応_フルボイス',[r for r in R if r[0]=='A']),('B','B_イベント_フルボイス',[r for r in R if r[0]=='B']),('D','D_鉢合わせ_フルボイス',[r for r in R if r[0]=='D']),('C','C_イベント_汎用の声',[('C',f'表情「{EXJ[e]}」の台詞の頭に鳴らす',t,t) for e,t in zip(EXPR,G[c])]),('E','E_棟の対立_フルボイス',[r for r in R if r[0]=='E'])]
    # 1 人分を種類の順（A→B→D→C）に並べ、約 5 分（LIMIT 字以内）の塊に均等に分ける
    allr=[(label,r) for g,label,lst in groups for r in lst]
    total=sum(len(r[3])+2 for _,r in allr)
    n=-(-total//LIMIT); target=total/n
    chunk=[]; k=1; acc=0
    for label,r in allr:
        L=len(r[3])+2
        if acc and (acc+L>LIMIT or (acc>=target and k<n)): k+=1; acc=0
        chunk.append(k); acc+=L
    n=k
    with open(os.path.join(d,'01_台本.csv'),'w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f); w.writerow(['塊','ID','種類','鳴る所','読み上げ文（ElevenLabs に貼る）','画面の字幕（ゲームの文）'])
        cnt={}
        for (label,r),ci in zip(allr,chunk):
            g=label[0]; cnt[g]=cnt.get(g,0)+1
            w.writerow([f'{ci}/{n}',f'{g}{cnt[g]:03d}',label[2:],r[1],r[3],r[2]])
    for ci in range(1,n+1):
        texts=[r[3] for (label,r),cc in zip(allr,chunk) if cc==ci]
        open(os.path.join(d,f'貼り付け_{ci}of{n}.txt'),'w',encoding='utf-8').write('\n\n'.join(texts)+'\n')
    sizes.append((nm,n,[len(open(os.path.join(d,f'貼り付け_{ci}of{n}.txt'),encoding='utf-8').read()) for ci in range(1,n+1)]))
    a,b,dd=len(groups[0][2]),len(groups[1][2]),len(groups[2][2])
    ee=len(groups[4][2])
    summary.append([nm,a,b,dd,len(G[c]),ee,gen[c],a+b+dd+len(G[c])+ee])
with open(os.path.join(OUT,'00_一覧.csv'),'w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f); w.writerow(['人物','A 自己紹介の反応（フル）','B イベント（フル）','D 鉢合わせ（フル）','C 汎用の声','E 棟の対立（フル）','汎用で代用するイベントの台詞数','録る本数の合計'])
    for s in summary: w.writerow(s)
    w.writerow(['合計']+[sum(s[i] for s in summary) for i in range(1,8)])
print(sizes); print(summary, [sum(s[i] for s in summary) for i in range(1,8)])
