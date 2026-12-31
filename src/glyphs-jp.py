# src/works.mjs に出てくる文字だけを Noto Sans JP から抜き出し、assets/glyphs-jp.json を作る。
#   python src/glyphs-jp.py   （リポジトリの直下で。fonttools が要る）
import json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
src=open('src/works.mjs',encoding='utf-8').read()
chars=sorted(set(c for c in src if ord(c)>0x2fff or 32<=ord(c)<127))
o={'_':'Outlines from Noto Sans JP, Copyright 2014-2021 Adobe (http://www.adobe.com/). SIL Open Font License 1.1 (https://openfontlicense.org)'}
for key,w in (('jp',400),('jpb',800)):
    t=TTFont('C:/Windows/Fonts/NotoSansJP-VF.ttf')
    t=instantiateVariableFont(t,{'wght':w});cm=t.getBestCmap();gs=t.getGlyphSet();q=1000/t['head'].unitsPerEm;g={}
    for c in chars:
        if key=='jpb' and ord(c)<128 or ord(c) not in cm: continue
        p=SVGPathPen(gs,ntos=lambda v:str(round(v)));gs[cm[ord(c)]].draw(TransformPen(p,(q,0,0,q,0,0)));g[c]=[round(gs[cm[ord(c)]].width*q),p.getCommands()]
    o[key]={'glyphs':g}
json.dump(o,open('assets/glyphs-jp.json','w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
print(len(o['jp']['glyphs']),len(o['jpb']['glyphs']))
