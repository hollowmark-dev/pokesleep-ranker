# サブスキル1つで自分の稼ぎが何%増えるかの試算（WEIGHTS.md「ポケモンごとの補正」の検算用。アプリでは使わない）。
# 使い方: python tools/model/gain_model.py <pokemon.json のあるフォルダ>
#   データは github.com/nitoyon/pokesleep-tool（MIT）の src/data/pokemon.json を nito_main.json の名前で置く。
# 仮定: Lv60、夜8.5時間放置、げんき補正 昼0.5/夜0.46、料理倍率2、おてつだいボーナスは残り4匹が同じくらい稼ぐとみなす。
import json,sys,math
sys.stdout.reconfigure(encoding='utf-8')
J=json.load(open(sys.argv[1]+'/nito_main.json',encoding='utf-8'))
base=dict(normal=28,fire=27,water=31,electric=25,grass=30,ice=32,fighting=27,poison=32,ground=29,flying=24,psychic=26,bug=24,rock=30,ghost=26,dragon=35,dark=31,steel=33,fairy=26)
E=dict(leek=185,mushroom=167,egg=115,potato=124,apple=90,herb=130,sausage=103,milk=98,honey=101,oil=121,ginger=109,tomato=110,cacao=151,tail=342,soy=100,corn=140,coffee=153,pumpkin=250,avocado=162,nuts=112)
CS=[400,569,785,1083,1496,2066,3212];CM=[880,1251,1726,2383,3290,4546,6858]
OWN={'Berry Burst':[11,14,21,24,27,30],'Berry Burst (Disguise)':[8,10,15,17,19,21],'Berry Burst (Draco Meteor)':[18,30,37,45,49,55]}
OTH={'Berry Burst':[1,2,2,3,4,5],'Berry Burst (Disguise)':[1,2,2,3,4,5],'Berry Burst (Draco Meteor)':[1,1,2,3,4,4]}
FL={'Charge Strength S':CS,'Charge Strength M':CM,'Charge Strength S (Random)':[500,711.5,981.5,1354,1870,2582.5,4015],'Charge Strength S (Stockpile)':[644.3,915.95,1263.97,1745.19,2408.59,3327.75,4834.38],'Berry Zone (Psystrike)':[1408,2002,2762,3813,5264,7274]}
def out(x,L,sl,subs,fav,cook,area):
    g=lambda k:k in subs
    b0=base[x['type']]; bs=max(b0+L-1,round(1.025**(L-1)*b0))*fav*area
    sp=1-min(.35,.14*g('spM')+.07*g('spS')+.05*g('hb'))
    iv=x['frequency']*(1-(L-1)*.002)*sp
    p=x['ingRate']/100*(1+.36*g('ingM')+.18*g('ingS')); q=x['skillRate']/100*(1+.36*g('trM')+.18*g('trS'))
    B=(2 if x['specialty'] in('Berries','All') else 1)+g('bS')
    c=x['ing1']; n=(c['c1']+(c['c2'] or 0))/2; ing=p*n*E.get(c['name'],110)*cook*area
    cap=x['carryLimit']+5*max(0,x['evolutionCount'])+18*g('cL')+12*g('cM')+6*g('cS')
    hd=15.5*3600/(iv*.5); hn=8.5*3600/(iv*.46)
    full=min(hn,cap/((1-p)*B+p*n)); 
    berries=(hd+full)*(1-p)*B+(hn-full)*B; ingE=(hd+full)*ing
    roll=min(hn,full+4); nt=0
    # 夜の発動は2回までためられる
    Pn=[math.comb(int(roll),k)*q**k*(1-q)**(int(roll)-k) for k in (0,1)]; nt=Pn[1]+2*(1-sum(Pn)) if x['specialty']=='Skills' else 1-Pn[0]
    trig=hd*q+nt
    mx=6 if x['skill'] in OWN or 'Zone' in x['skill'] else 7
    l=min(mx,sl+2*g('lvM')+g('lvS'))-1; k=x['skill']
    if k in OWN: sk=trig*(OWN[k][l]*bs+4*OTH[k][l]*bs)
    else: sk=trig*FL[k][l]*area
    return berries*bs,ingE,sk,trig,full*iv*.46/3600
names=['trM','trS','lvM','lvS','bS','hb','spM','spS','cL','cM','ingM','ingS']
def table(title,ns,**kw):
    print('\n##',title,kw); print('種族'.ljust(12),'きのみ/食材/スキル% 発動/日 満杯h |',' '.join(n.rjust(5) for n in names))
    for n in ns:
        x=[y for y in J if y['name']==n][0]
        bs=kw.get('have',[]);k={a:b for a,b in kw.items() if a!='have'}
        o=out(x,subs=bs,**k); T=sum(o[:3]); g={}
        for s in names:
            if s in bs: g[s]=None;continue
            r=sum(out(x,subs=bs+[s],**k)[:3])/T-1
            if s=='hb': r+=4*(1/.95-1)   # ほかの4匹が同じくらい稼ぐとみなす
            g[s]=r
        ref=g['trM'] if g['trM'] else g['trS']*2
        print(n[:11].ljust(12),'%2.0f/%2.0f/%2.0f %4.1f %4.1f |'%(100*o[0]/T,100*o[1]/T,100*o[2]/T,o[3],o[4]),' '.join(('  —  ' if g[s] is None else '%5.1f'%(100*g[s])) for s in names))
BB=['Mimikyu','Sceptile','Infernape','Braviary','Latios']
table('バースト 好物なし',BB,L=60,sl=4,fav=1,cook=2,area=1.5)
table('バースト 好物あり',BB,L=60,sl=4,fav=2,cook=2,area=1.5)
table('バースト Lv30 スキルLv3',BB,L=30,sl=3,fav=2,cook=1.5,area=1.3)
table('バースト 確率Mを持っている',BB,L=60,sl=4,fav=2,cook=2,area=1.5,have=['trM'])
EN=['Ampharos','Espeon','Noivern','Sudowoodo','Golduck','Drifblim','Mewtwo']
table('エナジー系 好物なし',EN,L=60,sl=4,fav=1,cook=2,area=1.5)
table('エナジー系 好物あり',EN,L=60,sl=4,fav=2,cook=2,area=1.5)
