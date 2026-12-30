# the sheets of a workbook as rows, by the standard library alone: readxlsx.py <file> <out.json>
import sys, zipfile, json, re
import xml.etree.ElementTree as E
N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'; z=zipfile.ZipFile(sys.argv[1]); shared=[]
if 'xl/sharedStrings.xml' in z.namelist():
    for _,e in E.iterparse(z.open('xl/sharedStrings.xml')):
        if e.tag==N+'si': shared.append(''.join(t.text or '' for t in e.iter(N+'t'))); e.clear()
names=[s.get('name') for s in E.parse(z.open('xl/workbook.xml')).iter(N+'sheet')]; print(names); out={}
def col(r):
    n=0
    for c in re.match('[A-Z]+',r)[0]: n=n*26+ord(c)-64
    return n-1
for f in sorted((n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml',n)), key=lambda n:int(re.search(r'\d+',n)[0])):
    rows=[]
    for _,e in E.iterparse(z.open(f)):
        if e.tag!=N+'row': continue
        r={}
        for c in e:
            v=c.find(N+'v'); t=c.get('t')
            if v is not None: r[col(c.get('r'))]=shared[int(v.text)] if t=='s' else v.text if t=='str' else float(v.text)
            elif t=='inlineStr': r[col(c.get('r'))]=''.join(x.text or '' for x in c.iter(N+'t'))
        rows.append([r.get(i) for i in range(max(r)+1)] if r else []); e.clear()
    out[f]=rows; print('##',f,len(rows))
    for r in rows[:4]: print([str(v)[:24] for v in r[:24]],len(r))
json.dump(out,open(sys.argv[2],'w'))
