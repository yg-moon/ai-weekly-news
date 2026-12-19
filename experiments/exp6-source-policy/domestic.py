# 국내 재현: 지금 방식(일간지 10곳 1면 + 클릭)의 상위 5건을 소스를 줄였을 때 얼마나 재현하는지 잰다.
# 입력은 exp1 의 W14~W39 1면 집계다. 실행: python3 experiments/exp6-source-policy/domestic.py
import os
ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..",".."))
import re,glob,os,collections,statistics,itertools
D=ROOT+"/experiments/exp1-news-selection/data/domestic-front"
ALL=["조선","중앙","동아","한겨레","경향","한국","서울","국민","세계","문화"]
S5=["조선","동아","서울","세계","문화"]; S3=["동아","서울","문화"]
weeks={}
for f in sorted(glob.glob(D+"/W*/count-detail.txt")):
    wk=f.split("/")[-2]; topics=[];cur=None
    for line in open(f):
        if line.startswith("## "):
            name=line[3:].strip(); cur={"name":name,"F":[],"C":[]}; topics.append(cur)
        elif cur and line.startswith("  F "):
            p=line.split(None,3); cur["F"].append((p[1],p[2]))
        elif cur and line.startswith("  C "):
            p=line.split(None,3); cur["C"].append((p[1],p[2]))
    weeks[wk]=[t for t in topics if not t["name"].startswith("X")]
def key(t,papers,click=True):
    f=[x for x in t["F"] if x[1] in papers]
    k=[len({x[1] for x in f}),len({x[0] for x in f})]
    if click: k+= [len({x[1] for x in t["C"]}),len({x[0] for x in t["C"]})]
    return tuple(k)
def pub(t):
    m=re.match(r"K(\d)",t["name"]); return int(m.group(1)) if m else None
def exp_in_top5(ts,keyf):
    ks=[keyf(t) for t in ts]; res={}
    for i,t in enumerate(ts):
        better=sum(1 for k in ks if k>ks[i]); tied=sum(1 for k in ks if k==ks[i])
        res[t["name"]]=max(0,min(1,(5-better)/tied))
    return res
def pairs(ts,ka,kb):
    agree=dis=tie=0
    for a,b in itertools.combinations(ts,2):
        A,B=ka(a),ka(b)
        if A==B: continue
        x,y=kb(a),kb(b)
        if x==y: tie+=1
        elif (A>B)==(x>y): agree+=1
        else: dis+=1
    return agree,dis,tie
schemes={"현재(10곳+클릭)":lambda t:key(t,ALL,True),"10곳(클릭 없음)":lambda t:key(t,ALL,False),"5곳(클릭 없음)":lambda t:key(t,S5,False),"5곳+클릭":lambda t:key(t,S5,True),"동아·서울·문화(클릭 없음)":lambda t:key(t,S3,False)}
base=schemes["현재(10곳+클릭)"]
print("weeks",len(weeks),"topics",sum(len(v) for v in weeks.values()),"published",sum(1 for v in weeks.values() for t in v if pub(t)))
for name,kf in schemes.items():
    top=0;n=0;zero=0;p1=0;a=d=ti=0
    for wk,ts in weeks.items():
        e=exp_in_top5(ts,kf)
        for t in ts:
            if pub(t):
                n+=1; top+=e[t["name"]]
                if kf(t)[0]==0: zero+=1
        k1=[t for t in ts if pub(t)==1]
        if k1:
            ks=[kf(t) for t in ts]; mx=max(ks)
            if kf(k1[0])==mx: p1+=1/ks.count(mx)
        x,y,z=pairs(ts,base,kf); a+=x;d+=y;ti+=z
    print(f"{name}: 실린5건이 상위5 {top:.1f}/{n} ({top/n:.0%}) | 실린1위가 1위(기댓값) {p1:.1f}/{len(weeks)} | 1면0 실린항목 {zero} | 현재 대비 순서 일치 {a} 반대 {d} 동점 {ti}")
# paper share
cnt=collections.Counter(x[1] for v in weeks.values() for t in v for x in t["F"])
print(cnt.most_common())
import json
print("--- runs 매칭")
R=ROOT+"/data/runs"
mapped={}
tot=hit=0
for wk,ts in weeks.items():
    sel=(json.load(open(f"{R}/2026-{wk}.json")).get("selection") or {}).get("korea",[])
    for s in sel:
        tot+=1
        want=(s["outlets"],s["days"],s["click"][1],s["click"][0])
        c=[t for t in ts if key(t,ALL,True)==want]
        if len(c)==1: hit+=1; mapped[(wk,c[0]["name"])]=s
print("매칭",hit,"/",tot)
print("--- 현재 방식 상위5 기준")
def top5set(ts,kf):
    return exp_in_top5(ts,kf)
for name,kf in schemes.items():
    ov=0;one=0;wk_full=0
    for wk,ts in weeks.items():
        b=top5set(ts,base); s=top5set(ts,kf)
        ov+=sum(b[n]*s[n] for n in b)
        ks=[base(t) for t in ts]; top=[t for t in ts if base(t)==max(ks)]
        sk=[kf(t) for t in ts]; mx=max(sk)
        one+=sum(1 for t in top if kf(t)==mx)/len(top)/sk.count(mx)*1 if top else 0
    print(f"{name}: 상위5 겹침 {ov/len(weeks):.2f}/5, 1위 일치 {one:.1f}/{len(weeks)}")
print("--- 5곳으로 바꿀 때 상위5에서 빠지는 사안 예")
for wk,ts in weeks.items():
    b=top5set(ts,base); s=top5set(ts,schemes["5곳(클릭 없음)"])
    out=[t for t in ts if b[t["name"]]>=0.99 and s[t["name"]]<0.5]
    inn=[t for t in ts if b[t["name"]]<0.5 and s[t["name"]]>=0.99]
    for t in out:
        papers=sorted({x[1] for x in t["F"]})
        print(wk,"빠짐",t["name"],key(t,ALL,False),"→",key(t,S5,False),"",",".join(papers))
    for t in inn: print(wk,"들어옴",t["name"],key(t,ALL,False),"→",key(t,S5,False))
