import re,json,hashlib,pathlib,argparse
parser=argparse.ArgumentParser(description='Extract the reviewed SWE inventory from official PDFs converted with pdftotext -layout.')
parser.add_argument('source_directory',type=pathlib.Path)
parser.add_argument('--learning-version',default='learning-v1',help='Use a new learning version after changing published material.')
args=parser.parse_args()
root=args.source_directory
b=(root/'babcock.txt').read_text(); n=(root/'nuc-computing.txt').read_text()
# Explicit placement transcribed from the institution's tables, never inferred from codes.
rows='''200|1|BU-GST021|Citizenship Orientation|0|unknown
200|2|BU-GST022|Citizenship Orientation|0|unknown
200|2|GST212|Philosophy, Logic and Human Existence|2|core
200|1|ENT211|Entrepreneurship and Innovation|2|core
200|1|MTH201|Mathematical Methods I|2|core
200|2|MTH202|Elementary Differential Equations|2|core
200|1|COS201|Computer Programming I|3|core
200|2|COS202|Computer Programming II|3|core
200|1|SEN201|Introduction to Software Engineering|2|core
200|1|CSC203|Discrete Structures|2|core
200|2|INS204|System Analysis and Design|3|core
200|1|IFT211|Digital Logic Design|2|core
200|2|IFT212|Computer Architecture and Organisation|2|core
200|2|BU-SEN212|Internet Technology Web Application Development|3|core
200|1|BU-GST215|Adventist Heritage|3|core
200|2|BU-GST200|Communication in French|1|core
200|1|BU-GST221|Introduction to Agriculture|1|core
200|2|BU-GST220|Origins and Science|1|core
200|1|BU-COS209|Innovations in Web Design and Development|2|core
300|1|BU-GST031|Citizenship Orientation|0|unknown
300|2|BU-GST032|Citizenship Orientation|0|unknown
300|2|GST312|Peace and Conflict Resolution|2|core
300|2|ENT312|Venture Creation|2|core
300|1|SEN301|Object-Oriented Analysis and Design|2|core
300|2|SEN304|Software Testing and Quality Assurance|2|core
300|2|SEN306|Software Construction|2|core
300|2|SEN322|Software Engineering Innovation and New Technology|2|core
300|2|SEN350|SIWES|6|core
300|1|CSC301|Data Structures|3|core
300|2|CSC308|Operating Systems|3|core
300|1|BU-CSC333|Database Systems Design, Implementation and Mgt.|2|core
300|1|BU-CSC307|Linux System Administration|3|core
300|1|BU-SEN303|Introduction to Big Data Engineering|2|core
300|1|BU-GST317|Fundamentals of Christian Faith|3|core
300|1|BU-SEN313|Mobile Application Development|2|core
300|1|CSC309|Artificial Intelligence|2|core
300|2|BU-GST312|Family Life|1|core
300|1|BU-COS325|Introduction to Machine Learning|2|core
400|1|BU-GST041|Citizenship Orientation|0|unknown
400|2|BU-GST042|Citizenship Orientation|0|unknown
400|1|COS409|Research Methodology and Technical Report Writing|3|core
400|1|SEN401|Software Configuration Management and Maintenance|2|core
400|2|SEN410|Software Architecture and Design|2|core
400|2|SEN490|Final Year Student’s Project|6|core
400|1|INS401|Project Management|2|core
400|2|BU-SEN406|Formal Methods in Software Engineering|2|core
400|1|BU-SEN407|Software Measurement and Metrics|2|core
400|1|BU-SEN411|Open-Source Systems Development|2|core
400|1|BU-SEN417|Human Computer Interaction and Emerging Technologies|3|core
400|2|BU-SEN418|Professional Ethics and Practices|2|core
400|1|CSC401|Algorithms and Complexity Analysis|2|core
400|2|CYB402|Steganography-Access Methods and Data Hiding|2|core
400|2|IFT410|System Integration and Architecture|2|core
400|2|BU-GST400|Religion and Social Ethics|3|core
400|1|BU-COS419|Agile Development and Scrum|2|core'''
normalize=lambda c:re.sub(r'[^A-Z0-9]','',c.upper())
# Course headings are identified in the learning-outcomes sections, not in a table of contents.
pat=re.compile(r'(?m)^\s*((?:BU\s*-\s*)?(?:COS|CSC|SEN|IFT|INS|GST|ENT|MTH|DTS|CYB)\s*-?\s*\d{3})\s*:?\s+([^\n]+)')
def clean(t):
    t=re.sub(r'(?m)^\s*\d+\s*$','',t)
    t=re.sub(r'(?m)^Computing\s+\d+\s*$','',t)
    t=re.sub(r'(?m)^\s*New\s*$','',t)
    return re.sub(r'\s+',' ',t).strip()
def desc(text,start):
    matches=[m for m in pat.finditer(text,start) if '(' in text[m.start():m.start()+250] and re.search(r'\d\s*[Uu]nits?',text[m.start():m.start()+250])]
    out={}
    for i,m in enumerate(matches):
        raw=text[m.start():matches[i+1].start() if i+1<len(matches) else len(text)]
        header=re.match(r'\s*.*?\((.*?)\)',raw,re.S)
        if not header:continue
        head=clean(raw[:header.end()]); code=normalize(m[1]); units=re.search(r'(\d+)\s*[Uu]nits?',head)
        outcomes=re.split(r'Learning Outcomes\s*:?',raw,flags=re.I)
        contents=re.split(r'Course Contents\s*:?',raw,flags=re.I)
        learning=[]
        if len(outcomes)>1:
            segment=re.split(r'Course Contents',outcomes[1],flags=re.I)[0]
            learning=[clean(x).rstrip(';') for x in re.split(r'(?:^|\n)\s*\d+[.)]\s*',segment)[1:] if clean(x)]
        content=clean(re.split(r'Minimum Academic Standard',contents[1],flags=re.I)[0]) if len(contents)>1 else None
        lab=re.search(r'Lab\s*[Ww]ork\s*:\s*(.*)',content or '')
        out[code]={'code':m[1].strip(),'title':clean(head[len(m[1]):].split('(')[0]).lstrip(': '),'credits':int(units[1]) if units else None,'header':head,'learningOutcomes':learning,'contents':content,'practicalRequirements':lab[1] if lab else None,'sourceId':'babcock-bulletin' if text is b else 'nuc-computing-2023','page':text[:m.start()].count('\f')+1}
    return out
bd=desc(b,b.index('Learning Outcomes and Course Contents')); nd=desc(n,n.index('B.Sc. Software Engineering\n'))
# Restrict national table extraction to the SWE global course structure.
start=n.index('Global Course Structure',n.index('B.Sc. Software Engineering\n'))
end=n.index('Course Contents and Learning Outcomes',start)
national=[];level=None
lines=n[start:end].splitlines()
for i,line in enumerate(lines):
    if re.match(r'^(200|300|400) Level',line):level=int(line[:3])
    if line.startswith('100 Level'):level=100
    if level not in (200,300,400):continue
    m=re.match(r'^\s*((?:GST|ENT|MTH|COS|CSC|SEN|INS|IFT)\s*\d{3})\s+(.+?)\s{2,}(\d+)\s+C\s+(\d+)\s+(\d+)',line)
    if m:
        title=m[2].strip()
        if i+1<len(lines) and lines[i+1].startswith('             ') and not re.search(r'\d',lines[i+1]) and not lines[i+1].strip()=='TOTAL':title+=' '+lines[i+1].strip()
        national.append({'code':normalize(m[1]),'title':title,'level':level,'semester':None,'credits':int(m[3]),'classification':'core','lectureHours':int(m[4]),'practicalHours':int(m[5]),'sourceId':'nuc-computing-2023','page':n[:n.index(line,start)].count('\f')+1,'descriptionRecord':nd.get(normalize(m[1]))})
# Two national rows have no separating column gap in the PDF text extraction.
for code,title,credits,lh,ph in [('GST212','Philosophy, Logic And Human Existence',2,30,0),('IFT212','Computer Architecture and Organisation',2,15,45)]:
    national.append({'code':code,'title':title,'level':200,'semester':None,'credits':credits,'classification':'core','lectureHours':lh,'practicalHours':ph,'sourceId':'nuc-computing-2023','page':204,'descriptionRecord':nd.get(code)})
courses=[]
for line in rows.splitlines():
    level,sem,code,title,credits,status=line.split('|'); page={'200':7,'300':9,'400':11}[level]
    c={'id':code.lower(),'code':code,'title':title,'level':int(level),'semester':int(sem),'credits':int(credits),'classification':None if status=='unknown' else status,'pathways':['utme','direct-entry'],'provenance':{'sourceId':'babcock-bulletin','page':page,'section':f'{level} Level Courses table','verifiedFields':['code','title','level','semester','credits']+(['classification'] if status!='unknown' else [])},'descriptionRecord':bd.get(normalize(code)),'prerequisites':None,'contentStatus':'needs_review','modules':[],'discrepancies':[]}
    if code in ('COS201','COS202'): c['pathways']=['utme'];c['alternatePlacements']=[{'pathway':'direct-entry','level':300,'semester':int(sem),'sourceId':'babcock-bulletin','page':10}]
    if code in ('CYB402','IFT410'):c['discrepancies'].append('Table prefixes this code with an asterisk but does not explain the marker. The status column says C; do not infer elective status.')
    if c['descriptionRecord'] and c['descriptionRecord']['credits']!=c['credits']:c['discrepancies'].append('Course-table credits differ from description-header credits; retain both. Institutional table placement is displayed.')
    if code in ('BU-CSC307','BU-CSC333'):c['relatedDescriptionRecords']=[bd.get(normalize(code.replace('CSC','COS')))];c['discrepancies'].append('Table uses BU-CSC; description uses BU-COS. These are preserved as related, unconfirmed identities; outcomes are not silently assigned.')
    if code=='SEN350':c['discrepancies'].append('Institutional table has SEN350, 6 credits, semester 2; descriptions instead contain SEN299 and SEN399, 3 credits each, during long vacations. No equivalence is asserted.')
    if code=='SEN490':c['discrepancies'].append('Institutional table has SEN490 (6 credits); national table has SEN497 and SEN498 (3 credits each). The SEN490 description refers to SEN497 although it is absent from the institutional table.')
    if code=='BU-SEN303':c['discrepancies'].append('Institutional table says 2 credits; description header says 3.')
    if code=='ENT211':c['discrepancies'].append('National table uses ENT212; national description and institutional table use ENT211. No course-code equivalence is assumed.')
    if code=='MTH202':c['discrepancies'].append('National table title is Mathematical Methods II; institutional table and descriptions use Elementary Differential Equations.')
    if c['descriptionRecord'] and clean(c['descriptionRecord']['title']).lower()!=clean(c['title']).lower():c['discrepancies'].append('The detailed description uses the title '+c['descriptionRecord']['title']+'; the displayed title is retained from the institutional course table.')
    if c['descriptionRecord'] is None:c['missingFields']=['official description','learning outcomes','topic coverage','practical requirements','documented prerequisites']
    courses.append(c)
# Direct entry explicitly places first-year-numbered courses at 200L.
for code,title,sem in [('COS101','Introduction to Computing Sciences',1),('COS102','Problem Solving',2)]:
    courses.append({'id':code.lower()+'-de','code':code,'title':title,'level':200,'semester':sem,'credits':3,'classification':'core','pathways':['direct-entry'],'provenance':{'sourceId':'babcock-bulletin','page':8,'section':'200 LEVEL DIRECT ENTRY','verifiedFields':['code','title','level','semester','credits','classification']},'descriptionRecord':bd.get(code),'prerequisites':None,'contentStatus':'needs_review','modules':[],'discrepancies':['Placed at 200L for direct entry by the explicit institutional table; not inferred from its number.']})
sources=[{'id':'babcock-bulletin','institution':'Babcock University','url':'https://babcock.edu.ng/storage/media/bulletin/PH8JnZJthvfU5bwGfV8HV4IM6LshoW-metaQi5TYy4gKEhvbnMuKSBTb2Z0d2FyZSBFbmdpbmVlcmluZy5wZGY%3D-.pdf','edition':None,'effectiveCohort':None,'sha256':hashlib.sha256((root/'babcock.pdf').read_bytes()).hexdigest(),'retrievedAt':'2026-10-15','status':'verified'}, {'id':'nuc-computing-2023','institution':'National Universities Commission','url':'https://www.nuc.edu.ng/wp-content/uploads/2026/03/Computing-CCMAS-2023-FINAL.pdf','indexUrl':'https://www.nuc.edu.ng/ccmas/','edition':'Computing CCMAS 2023 (filename)','sha256':hashlib.sha256((root/'nuc-computing.pdf').read_bytes()).hexdigest(),'retrievedAt':'2026-10-15','status':'verified'}]
data={'schemaVersion':1,'id':'babcock-software-engineering','version':'bulletin-sha256-'+sources[0]['sha256'][:12]+'-'+args.learning_version,'title':'Software Engineering','status':'needs_review','applicability':{'requestedCohort':'2025/2026 onward','confirmed':False,'note':'The linked bulletin does not establish its effective cohort. Future revisions must use new versions.'},'sources':sources,'notes':['Babcock page 5 totals conflict with the detailed tables: retain the detailed table placements, not the summary totals.','300L table labels TOTAL (42 UNITS) but displayed semester sums 21+20 equal 41; do not silently repair the source.','No formal prerequisites were found; null means not documented, not no prerequisite knowledge.','The national table supplies academic levels, not semesters; national semester values remain null.'],'nationalCourses':national,'unplacedNationalDescriptionRecords':[nd['ENT211']] if 'ENT211' in nd else [],'unplacedDescriptionRecords':[bd[k] for k in ['SEN299','SEN399','DTS204','IFT342'] if k in bd],'courses':courses}
pathlib.Path('study-content/software-engineering/curriculum.json').write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
print(json.dumps({'institutionalRecords':len(courses),'nationalRecords':len(national),'descriptions':sum(bool(c['descriptionRecord']) for c in courses),'levels':{str(l):sum(c['level']==l and 'utme' in c['pathways'] for c in courses) for l in [200,300,400]}}))
print('Missing descriptions:',[c['code'] for c in courses if not c['descriptionRecord']])
