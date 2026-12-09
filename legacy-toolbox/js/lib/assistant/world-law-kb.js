/* ============================================================
   Law across the world for the Assistant.

   worldLaw() answers in five ways:
   - country:       a profile: legal family, constitution, highest
                    courts, legislature, data-protection law and where
                    the primary law is published;
   - compare:       several profiles side by side, plus the concepts
                    that differ between legal families on a topic;
   - concept:       how legal families think about a topic (sources of
                    law, precedent, contract, crime, procedure, Sharia,
                    customary law, limitation periods…);
   - international: the courts, treaties and bodies above states;
   - sources:       how to research a country's law and where its
                    official texts live.
   The profiles hold the stable structure of each system. Statutes
   change: the notes tell the model to check current law on the web
   and cite it, and that none of this is legal advice.
   ============================================================ */

const C = (iso, name, family, constitution, courts, legislature, privacy, sources, notes = '') => ({ iso, name, family, constitution, courts, legislature, privacy, sources, notes });

export const COUNTRIES = [
  // Africa
  C('NG', 'Nigeria', 'Mixed: English common law and statute, customary law, and Islamic (Sharia) law in the northern states', 'Constitution of the Federal Republic of Nigeria 1999 (as amended)', 'Supreme Court; Court of Appeal; Federal High Court, State High Courts, National Industrial Court, Sharia and Customary Courts of Appeal', 'National Assembly: Senate and House of Representatives; State Houses of Assembly', 'Nigeria Data Protection Act 2023 (Nigeria Data Protection Commission)', 'nigerialii.org; Laws of the Federation of Nigeria 2004 (LFN); state law reports', 'Federal system of 36 states and the FCT; received English law (statutes of general application in force on 1 January 1900). Toolbox has dedicated Nigerian legal tools: prefer them for Nigerian practice.'),
  C('GH', 'Ghana', 'Common law and customary law', 'Constitution of the Republic of Ghana 1992', 'Supreme Court; Court of Appeal; High Court', 'Parliament (unicameral)', 'Data Protection Act 2012 (Act 843)', 'ghalii.org'),
  C('KE', 'Kenya', 'Common law, with customary law and Islamic law (Kadhi courts) in personal matters', 'Constitution of Kenya 2010', 'Supreme Court; Court of Appeal; High Court; Employment and Labour Relations Court; Environment and Land Court', 'Parliament: National Assembly and Senate', 'Data Protection Act 2019', 'kenyalaw.org'),
  C('ZA', 'South Africa', 'Mixed: Roman-Dutch civil law, English common law and customary law', 'Constitution of the Republic of South Africa 1996', 'Constitutional Court (apex on all matters); Supreme Court of Appeal; High Court divisions', 'Parliament: National Assembly and National Council of Provinces', 'Protection of Personal Information Act 2013 (POPIA, in force 2021)', 'saflii.org; gov.za'),
  C('EG', 'Egypt', 'Civil law (French-influenced), with Islamic law governing personal status', 'Constitution of 2014 (amended 2019)', 'Supreme Constitutional Court; Court of Cassation; Supreme Administrative Court (State Council)', 'House of Representatives and Senate', 'Personal Data Protection Law No. 151 of 2020', 'Official Gazette (al-Jarida al-Rasmiya)'),
  C('MA', 'Morocco', 'Civil law (French-influenced) and Islamic law (family code, Moudawana)', 'Constitution of 2011', 'Court of Cassation; Constitutional Court', 'Parliament: House of Representatives and House of Councillors', 'Law 09-08 of 2009 on personal data', 'Bulletin Officiel'),
  C('ET', 'Ethiopia', 'Civil law (codes of the 1960s), with customary and religious courts in personal matters', 'Constitution of the Federal Democratic Republic of Ethiopia 1995', 'Federal Supreme Court (the House of the Federation interprets the Constitution)', 'Federal Parliamentary Assembly: House of Peoples’ Representatives and House of the Federation', 'Personal data protection proclamation (2024): check the current text', 'Federal Negarit Gazeta'),
  C('UG', 'Uganda', 'Common law and customary law', 'Constitution of the Republic of Uganda 1995', 'Supreme Court; Court of Appeal (also the Constitutional Court); High Court', 'Parliament (unicameral)', 'Data Protection and Privacy Act 2019', 'ulii.org'),
  C('TZ', 'Tanzania', 'Common law, customary law and Islamic law (personal matters); Zanzibar has its own legal system', 'Constitution of the United Republic of Tanzania 1977', 'Court of Appeal; High Court', 'Parliament (Bunge)', 'Personal Data Protection Act 2022', 'tanzlii.org'),
  C('RW', 'Rwanda', 'Mixed civil law and common law', 'Constitution of 2003 (revised 2015)', 'Supreme Court; Court of Appeal; High Court', 'Parliament: Chamber of Deputies and Senate', 'Law No. 058/2021 on the protection of personal data and privacy', 'Official Gazette; rwandalii.org'),
  C('CM', 'Cameroon', 'Bijural: common law in the two English-speaking regions, civil law elsewhere; OHADA business law', 'Constitution of 1972 (revised 1996)', 'Supreme Court; Constitutional Council', 'Parliament: National Assembly and Senate', 'Check current law (digital-economy laws in force)', 'Official Gazette; OHADA uniform acts (ohada.org)'),
  C('SN', 'Senegal', 'Civil law (French); OHADA uniform acts for business law', 'Constitution of 2001', 'Supreme Court; Constitutional Council', 'National Assembly', 'Law No. 2008-12 on personal data', 'Journal Officiel; ohada.org'),
  C('CI', 'Côte d’Ivoire', 'Civil law (French); OHADA uniform acts', 'Constitution of 2016', 'Court of Cassation; Council of State; Constitutional Council', 'Parliament: National Assembly and Senate', 'Law No. 2013-450 on personal data', 'Journal Officiel; ohada.org'),
  C('ZW', 'Zimbabwe', 'Roman-Dutch law, English common law and customary law', 'Constitution of Zimbabwe 2013', 'Constitutional Court; Supreme Court; High Court', 'Parliament: National Assembly and Senate', 'Cyber and Data Protection Act 2021', 'zimlii.org'),
  C('ZM', 'Zambia', 'Common law and customary law', 'Constitution of 1991 (amended 2016)', 'Supreme Court; Constitutional Court; Court of Appeal; High Court', 'National Assembly', 'Data Protection Act 2021', 'zambialii.org'),
  C('BW', 'Botswana', 'Roman-Dutch common law and customary law', 'Constitution of 1966', 'Court of Appeal; High Court', 'National Assembly (with the advisory Ntlo ya Dikgosi)', 'Data Protection Act (2018; revised 2024): check the current text', 'botswanalii.org'),
  // Europe
  C('GB', 'United Kingdom', 'Common law in England and Wales and in Northern Ireland; Scotland is a mixed civil and common law system', 'Uncodified: statutes (Magna Carta 1215, Bill of Rights 1689, Human Rights Act 1998, devolution Acts), conventions and case law', 'Supreme Court of the United Kingdom (since 2009); Court of Appeal; High Court (England and Wales); Court of Session (Scotland)', 'Parliament: House of Commons and House of Lords; devolved Scottish Parliament, Senedd Cymru, Northern Ireland Assembly', 'UK GDPR and Data Protection Act 2018 (amended by the Data (Use and Access) Act 2025)', 'legislation.gov.uk; bailii.org; nationalarchives case law'),
  C('IE', 'Ireland', 'Common law', 'Constitution of Ireland (Bunreacht na hÉireann) 1937', 'Supreme Court; Court of Appeal; High Court', 'Oireachtas: Dáil Éireann and Seanad Éireann', 'GDPR and Data Protection Act 2018', 'irishstatutebook.ie; courts.ie'),
  C('FR', 'France', 'Civil law (Napoleonic Code civil 1804)', 'Constitution of the Fifth Republic 1958', 'Court of Cassation (civil and criminal); Council of State (administrative); Constitutional Council', 'Parliament: National Assembly and Senate', 'GDPR and Loi Informatique et Libertés 1978 (CNIL)', 'legifrance.gouv.fr'),
  C('DE', 'Germany', 'Civil law (Bürgerliches Gesetzbuch 1900)', 'Basic Law (Grundgesetz) 1949', 'Federal Constitutional Court; Federal Court of Justice (civil and criminal); Federal Administrative, Finance, Labour and Social Courts', 'Bundestag and Bundesrat', 'GDPR and Federal Data Protection Act (BDSG) 2018', 'gesetze-im-internet.de; dejure.org'),
  C('IT', 'Italy', 'Civil law', 'Constitution of the Italian Republic 1948', 'Constitutional Court; Court of Cassation; Council of State', 'Parliament: Chamber of Deputies and Senate', 'GDPR and Privacy Code (Legislative Decree 196/2003)', 'normattiva.it'),
  C('ES', 'Spain', 'Civil law (with regional civil laws such as Catalonia’s)', 'Constitution of 1978', 'Constitutional Court; Supreme Court', 'Cortes Generales: Congress of Deputies and Senate', 'GDPR and LOPDGDD 2018', 'boe.es'),
  C('PT', 'Portugal', 'Civil law', 'Constitution of 1976', 'Constitutional Court; Supreme Court of Justice; Supreme Administrative Court', 'Assembly of the Republic', 'GDPR and Law 58/2019', 'dre.pt (Diário da República)'),
  C('NL', 'Netherlands', 'Civil law', 'Constitution of the Kingdom of the Netherlands (1815, revised 1983)', 'Supreme Court (Hoge Raad); courts may not test Acts of Parliament against the Constitution', 'States General: House of Representatives and Senate', 'GDPR and UAVG', 'wetten.overheid.nl; rechtspraak.nl'),
  C('BE', 'Belgium', 'Civil law', 'Constitution of 1831 (coordinated 1994)', 'Court of Cassation; Constitutional Court; Council of State', 'Federal Parliament: Chamber of Representatives and Senate', 'GDPR and the Law of 30 July 2018', 'ejustice.just.fgov.be'),
  C('CH', 'Switzerland', 'Civil law (Swiss Civil Code 1907)', 'Federal Constitution 1999', 'Federal Supreme Court', 'Federal Assembly: National Council and Council of States', 'Revised Federal Act on Data Protection (in force 1 September 2023)', 'fedlex.admin.ch'),
  C('SE', 'Sweden', 'Civil law (Nordic tradition)', 'Instrument of Government 1974 (one of four fundamental laws)', 'Supreme Court; Supreme Administrative Court', 'Riksdag (unicameral)', 'GDPR and the Data Protection Act 2018', 'riksdagen.se; lagen.nu'),
  C('NO', 'Norway', 'Civil law (Nordic tradition)', 'Constitution of 1814', 'Supreme Court', 'Storting', 'Personal Data Act 2018 (GDPR through the EEA)', 'lovdata.no'),
  C('PL', 'Poland', 'Civil law', 'Constitution of 1997', 'Supreme Court; Constitutional Tribunal; Supreme Administrative Court', 'Sejm and Senate', 'GDPR and the Act of 10 May 2018', 'isap.sejm.gov.pl'),
  C('RU', 'Russia', 'Civil law', 'Constitution of 1993 (amended 2020)', 'Constitutional Court; Supreme Court', 'Federal Assembly: State Duma and Federation Council', 'Federal Law No. 152-FZ on Personal Data (with data-localisation rules)', 'pravo.gov.ru'),
  C('UA', 'Ukraine', 'Civil law', 'Constitution of 1996', 'Supreme Court; Constitutional Court', 'Verkhovna Rada', 'Law on Personal Data Protection 2010', 'zakon.rada.gov.ua'),
  C('TR', 'Türkiye', 'Civil law (civil code derived from the Swiss)', 'Constitution of 1982', 'Constitutional Court; Court of Cassation; Council of State', 'Grand National Assembly', 'Law No. 6698 on the Protection of Personal Data (KVKK) 2016', 'mevzuat.gov.tr'),
  // Americas
  C('US', 'United States', 'Common law (civil law in Louisiana), federal and state systems', 'Constitution of the United States 1789 (27 amendments)', 'Supreme Court of the United States; 13 federal Courts of Appeals; district courts; each state has its own supreme court', 'Congress: House of Representatives and Senate', 'No general federal privacy law: sector laws (HIPAA, GLBA, COPPA) and state laws (California CCPA/CPRA and others)', 'congress.gov; govinfo.gov; law.cornell.edu; courtlistener.com'),
  C('CA', 'Canada', 'Common law (civil law in Quebec)', 'Constitution Acts 1867 and 1982 (Canadian Charter of Rights and Freedoms)', 'Supreme Court of Canada; Federal Court; provincial courts of appeal', 'Parliament: House of Commons and Senate', 'PIPEDA (private sector) and the Privacy Act (federal government); Quebec Law 25', 'laws-lois.justice.gc.ca; canlii.org'),
  C('MX', 'Mexico', 'Civil law', 'Political Constitution of 1917', 'Supreme Court of Justice of the Nation', 'Congress of the Union: Chamber of Deputies and Senate', 'Federal personal data law for private parties (replaced in 2025): check the current text', 'dof.gob.mx; diputados.gob.mx/LeyesBiblio'),
  C('BR', 'Brazil', 'Civil law', 'Constitution of 1988', 'Supreme Federal Court (STF); Superior Court of Justice (STJ)', 'National Congress: Chamber of Deputies and Federal Senate', 'General Data Protection Law (LGPD), Law 13.709/2018', 'planalto.gov.br; jusbrasil.com.br'),
  C('AR', 'Argentina', 'Civil law', 'Constitution of 1853 (reformed 1994)', 'Supreme Court of Justice', 'National Congress: Chamber of Deputies and Senate', 'Personal Data Protection Law 25.326 (2000)', 'infoleg.gob.ar; saij.gob.ar'),
  C('CL', 'Chile', 'Civil law', 'Constitution of 1980 (much amended)', 'Supreme Court; Constitutional Tribunal', 'National Congress: Chamber of Deputies and Senate', 'Law 19.628, replaced by Law 21.719 (2024) with a transition period', 'bcn.cl/leychile'),
  C('CO', 'Colombia', 'Civil law', 'Constitution of 1991', 'Constitutional Court; Supreme Court of Justice; Council of State', 'Congress: Chamber of Representatives and Senate', 'Law 1581 of 2012', 'secretariasenado.gov.co'),
  C('PE', 'Peru', 'Civil law', 'Constitution of 1993', 'Supreme Court; Constitutional Tribunal', 'Congress (unicameral; bicameral again from 2026)', 'Law 29733 (2011)', 'spij.minjus.gob.pe'),
  C('JM', 'Jamaica', 'Common law', 'Constitution of 1962', 'Court of Appeal; final appeals to the Judicial Committee of the Privy Council', 'Parliament: House of Representatives and Senate', 'Data Protection Act 2020', 'laws.moj.gov.jm'),
  // Middle East and Asia
  C('SA', 'Saudi Arabia', 'Islamic law (Sharia, Hanbali school) with royal decrees and new codifications (Civil Transactions Law 2023)', 'Basic Law of Governance 1992', 'Supreme Court; Board of Grievances (administrative)', 'Consultative Assembly (Shura Council, advisory)', 'Personal Data Protection Law 2021 (in force 2023)', 'laws.boe.gov.sa'),
  C('AE', 'United Arab Emirates', 'Civil law with Sharia; English common law in the DIFC and ADGM financial free zones', 'Constitution of 1971', 'Federal Supreme Court; Dubai and Abu Dhabi have their own court systems; DIFC and ADGM courts', 'Federal National Council (advisory)', 'Federal Decree-Law No. 45 of 2021 (PDPL); DIFC and ADGM have their own data laws', 'uaelegislation.gov.ae'),
  C('QA', 'Qatar', 'Civil law with Sharia', 'Constitution of 2004', 'Court of Cassation; Supreme Constitutional Court', 'Shura Council', 'Law No. 13 of 2016 on personal data privacy', 'almeezan.qa'),
  C('IL', 'Israel', 'Mixed: common law, civil-law codification and religious law for personal status', 'No single written constitution: the Basic Laws', 'Supreme Court (also sitting as the High Court of Justice)', 'Knesset', 'Protection of Privacy Law 1981 (Amendment 13 in force 2025)', 'nevo.co.il; gov.il'),
  C('IR', 'Iran', 'Islamic law (Ja’fari Shia) with civil-law codes', 'Constitution of 1979 (amended 1989)', 'Supreme Court', 'Islamic Consultative Assembly (Majlis), with the Guardian Council vetting legislation', 'No comprehensive data protection law', 'rc.majlis.ir'),
  C('PK', 'Pakistan', 'Common law with Islamic law', 'Constitution of 1973', 'Supreme Court; Federal Shariat Court; High Courts', 'Parliament: National Assembly and Senate', 'A personal data protection bill has been pending: check current status', 'pakistancode.gov.pk'),
  C('IN', 'India', 'Common law, with personal laws by religion (Hindu, Muslim, Christian, Parsi) for family matters', 'Constitution of India 1950', 'Supreme Court of India; High Courts', 'Parliament: Lok Sabha and Rajya Sabha', 'Digital Personal Data Protection Act 2023 (rules notified 2025)', 'indiacode.nic.in; indiankanoon.org; sci.gov.in'),
  C('BD', 'Bangladesh', 'Common law with personal laws', 'Constitution of 1972', 'Supreme Court (Appellate Division and High Court Division)', 'Jatiya Sangsad', 'Check current law', 'bdlaws.minlaw.gov.bd'),
  C('LK', 'Sri Lanka', 'Mixed: Roman-Dutch, English, Kandyan, Thesawalamai and Muslim law', 'Constitution of 1978', 'Supreme Court; Court of Appeal', 'Parliament', 'Personal Data Protection Act No. 9 of 2022', 'lawnet.gov.lk'),
  C('CN', 'China', 'Civil law (socialist legal system); Civil Code 2021', 'Constitution of 1982 (amended 2018)', 'Supreme People’s Court (courts do not review statutes: the NPC Standing Committee interprets the Constitution)', 'National People’s Congress and its Standing Committee', 'Personal Information Protection Law 2021 (PIPL), Data Security Law 2021, Cybersecurity Law 2017', 'flk.npc.gov.cn; court.gov.cn'),
  C('HK', 'Hong Kong (China)', 'Common law under "one country, two systems"', 'Basic Law 1997', 'Court of Final Appeal', 'Legislative Council', 'Personal Data (Privacy) Ordinance (Cap. 486)', 'elegislation.gov.hk; hklii.hk'),
  C('JP', 'Japan', 'Civil law (German- and French-influenced), with US influence after 1945', 'Constitution of Japan 1947', 'Supreme Court', 'National Diet: House of Representatives and House of Councillors', 'Act on the Protection of Personal Information (APPI, amended 2020 and 2022)', 'elaws.e-gov.go.jp; japaneselawtranslation.go.jp'),
  C('KR', 'South Korea', 'Civil law', 'Constitution of 1987', 'Supreme Court; Constitutional Court', 'National Assembly', 'Personal Information Protection Act 2011 (amended 2023)', 'law.go.kr'),
  C('TW', 'Taiwan', 'Civil law', 'Constitution of 1947 with Additional Articles', 'Constitutional Court; Supreme Court; Supreme Administrative Court', 'Legislative Yuan', 'Personal Data Protection Act 2010', 'law.moj.gov.tw'),
  C('SG', 'Singapore', 'Common law', 'Constitution of the Republic of Singapore 1965', 'Court of Appeal; High Court', 'Parliament', 'Personal Data Protection Act 2012', 'sso.agc.gov.sg; elitigation.sg'),
  C('MY', 'Malaysia', 'Common law, Islamic law for Muslims in state matters, and customary law in Sabah and Sarawak', 'Federal Constitution 1957', 'Federal Court; Court of Appeal; High Courts; Syariah courts', 'Parliament: Dewan Rakyat and Dewan Negara', 'Personal Data Protection Act 2010 (amended 2024)', 'lom.agc.gov.my; commonlii'),
  C('ID', 'Indonesia', 'Civil law (Dutch-derived), customary (adat) and Islamic law', 'Constitution of 1945 (amended 1999–2002)', 'Supreme Court; Constitutional Court', 'People’s Consultative Assembly (DPR and DPD)', 'Personal Data Protection Law No. 27 of 2022', 'peraturan.go.id; jdih'),
  C('PH', 'Philippines', 'Mixed civil law and common law; Sharia courts for Muslims in personal matters', 'Constitution of 1987', 'Supreme Court; Court of Appeals; Sandiganbayan', 'Congress: House of Representatives and Senate', 'Data Privacy Act 2012 (RA 10173)', 'lawphil.net; officialgazette.gov.ph'),
  C('TH', 'Thailand', 'Civil law', 'Constitution of 2017', 'Supreme Court; Constitutional Court; Supreme Administrative Court', 'National Assembly: House of Representatives and Senate', 'Personal Data Protection Act 2019 (in force 2022)', 'krisdika.go.th'),
  C('VN', 'Vietnam', 'Civil law (socialist legal system)', 'Constitution of 2013', 'Supreme People’s Court', 'National Assembly', 'Decree 13/2023 on personal data; a Personal Data Protection Law passed in 2025', 'vbpl.vn'),
  // Oceania
  C('AU', 'Australia', 'Common law; federal and state systems', 'Commonwealth of Australia Constitution Act 1900 (in force 1901)', 'High Court of Australia; Federal Court; state supreme courts', 'Parliament: House of Representatives and Senate', 'Privacy Act 1988 (amended 2024)', 'legislation.gov.au; austlii.edu.au'),
  C('NZ', 'New Zealand', 'Common law', 'Uncodified: Constitution Act 1986, NZ Bill of Rights Act 1990, Treaty of Waitangi principles', 'Supreme Court (since 2004); Court of Appeal; High Court', 'Parliament (unicameral)', 'Privacy Act 2020', 'legislation.govt.nz; nzlii.org'),
];

/* ---------------- concepts ---------------- */

const K = (id, title, match, points) => ({ id, title, match, points });
export const CONCEPTS = [
  K('families', 'Legal families', /famil|common law|civil law|legal system|tradition|mixed system|sharia|islamic|customary|religious law/i, [
    'Common law (England and former colonies): judges’ decisions bind later courts (precedent, stare decisis); trials are adversarial; statutes sit on top of case law.',
    'Civil law (continental Europe, Latin America, much of Asia and Francophone Africa): comprehensive codes are the main source; courts apply the code, academic doctrine is influential, procedure is more inquisitorial; past decisions persuade rather than bind (though apex courts’ case law is followed in practice).',
    'Islamic law (Sharia) draws on the Qur’an, the Sunnah, consensus (ijma) and analogy (qiyas), interpreted through schools: Hanafi, Maliki (North and West Africa, northern Nigeria), Shafi’i, Hanbali (Saudi Arabia), and Ja’fari (Shia). Most Muslim-majority states apply it to family law and combine it with civil or common law elsewhere.',
    'Customary law: the living rules of communities (marriage, land, inheritance, chieftaincy), recognised by courts across Africa and the Pacific when not repugnant to justice and statute.',
    'Mixed systems blend these: South Africa and Scotland (civil and common), Nigeria (common, customary, Islamic), Israel, the Philippines, Quebec and Louisiana.',
  ]),
  K('sources', 'Sources of law and their hierarchy', /source|hierarch|constitution|statute|regulation|precedent|supremacy|treaty|soft law/i, [
    'Usual hierarchy: the constitution, then statutes (acts), then subsidiary legislation (regulations, decrees, by-laws), then case law; in common law systems case law also interprets and fills gaps. Treaties bind domestically when incorporated (dualist states like the UK and Nigeria) or directly (monist states like the Netherlands).',
    'Federal states (US, Nigeria, Germany, Australia, India, Brazil, Canada) split power between the federation and the states; check which level makes the rule.',
    'EU law takes precedence over national law of member states in its fields (regulations apply directly, directives must be transposed).',
  ]),
  K('contract', 'Contract across legal families', /contract|offer|acceptance|consideration|breach|damages|specific performance|good faith/i, [
    'Common law: offer, acceptance, consideration (something of value given in exchange), intention to create legal relations and capacity. Damages are the usual remedy; specific performance is discretionary.',
    'Civil law: consent, capacity, a lawful object and (in French-tradition systems) a lawful cause; no consideration requirement, so a gratuitous promise can bind. Good faith runs through formation and performance (BGB §242); specific performance is a primary remedy.',
    'International sales: the UN Convention on Contracts for the International Sale of Goods (CISG, 1980) applies between businesses in contracting states unless excluded.',
    'Limitation periods differ: England and Wales 6 years for simple contracts (Limitation Act 1980); Germany 3 years from year-end of knowledge (BGB §195, §199); France 5 years (Code civil art. 2224); US states typically 3–6 years (4 for sale of goods under UCC §2-725). Check the local statute.',
  ]),
  K('criminal', 'Criminal law and procedure', /criminal|crime|mens rea|actus reus|offen[cs]e|bail|arrest|trial|sentenc|presumption of innocence/i, [
    'Most systems require a guilty act (actus reus) and a guilty mind (mens rea) unless the offence is strict liability; the prosecution proves guilt beyond reasonable doubt (common law) or to the judge’s inner conviction (civil law).',
    'Rights almost everywhere: presumption of innocence, to be told the charge, to a lawyer, to remain silent, to be tried within a reasonable time (ICCPR art. 14).',
    'Nigeria: the Criminal Code applies in the south, the Penal Code in the north (with Sharia penal laws in some northern states); the Administration of Criminal Justice Act 2015 governs federal procedure.',
  ]),
  K('procedure', 'Civil procedure and courts', /procedure|litigation|lawsuit|appeal|jurisdiction|court|arbitration|mediation|adr|enforce/i, [
    'Common law trials are adversarial with oral evidence and cross-examination; civil law proceedings are led more by the judge, largely in writing.',
    'Arbitration awards are enforceable in over 170 states under the New York Convention 1958; it is often easier to enforce an award abroad than a court judgment.',
    'Choose law and forum in the contract (governing law and jurisdiction or arbitration clauses); without them, conflict-of-laws rules decide.',
  ]),
  K('company', 'Companies and business law', /company|corporat|incorporat|shareholder|director|llc|plc|business registration|ohada|partnership/i, [
    'Common forms: private limited company (Ltd, LLC, GmbH, SARL), public company (PLC, AG, SA), partnership, sole proprietorship.',
    'Nigeria: the Companies and Allied Matters Act 2020 (CAMA) and the Corporate Affairs Commission (CAC) register companies; single-member private companies are allowed.',
    'OHADA: 17 West and Central African states share uniform business law (commercial companies, securities, insolvency, arbitration) with a common supreme court in Abidjan (CCJA).',
  ]),
  K('privacy', 'Data protection around the world', /privacy|data protection|gdpr|personal data|ndpa|popia|lgpd|pipl|ccpa|dpdp/i, [
    'The GDPR (EU, 2018) set the global template: lawful basis, purpose limitation, data minimisation, rights of access, correction and erasure, breach notification within 72 hours, fines up to 4% of worldwide turnover.',
    'Close relatives: UK GDPR, Nigeria’s NDPA 2023, Kenya’s DPA 2019, South Africa’s POPIA, Brazil’s LGPD, India’s DPDP Act 2023, China’s PIPL (with data-export security assessments).',
    'Cross-border transfers usually need adequacy, standard contractual clauses, binding corporate rules or consent.',
  ]),
  K('human-rights', 'Human rights systems', /human rights|echr|african charter|inter-american|un human rights|iccpr|udhr|freedom of/i, [
    'Universal: the Universal Declaration of Human Rights 1948; the ICCPR and ICESCR 1966; treaty bodies hear complaints where states accept them.',
    'Regional courts: European Court of Human Rights (Strasbourg, the ECHR 1950); Inter-American Court (San José); African Court on Human and Peoples’ Rights (Arusha) and the African Commission (Banjul) under the African Charter 1981; the ECOWAS Court of Justice (Abuja) hears human-rights cases directly from individuals.',
  ]),
  K('family', 'Family and inheritance', /marriage|divorce|custody|inheritance|succession|will|probate|family law|polygam/i, [
    'Family law is where religious and customary law most often apply: many states have separate personal laws by religion (India, Malaysia, Nigeria, Israel, Egypt).',
    'Civil-law states give children a reserved share (forced heirship) that a will cannot remove; common-law states mostly allow free testation with family-provision claims.',
    'Nigeria: statutory (Marriage Act) monogamous marriage, customary marriage and Islamic marriage coexist with different divorce and inheritance rules.',
  ]),
  K('property', 'Land and property', /land|property|title|lease|tenan|mortgage|real estate|conveyanc/i, [
    'Registration systems: title registration (Torrens: the register is conclusive; Australia, much of Africa) versus deed registration (records documents, title must be traced).',
    'Nigeria: the Land Use Act 1978 vests land in each state’s Governor; holders get a right of occupancy (Certificate of Occupancy), and transfers need the Governor’s consent.',
  ]),
];

export const INTERNATIONAL = [
  { name: 'International Court of Justice (The Hague)', what: 'UN court for disputes between states and advisory opinions; only states are parties.' },
  { name: 'International Criminal Court (The Hague)', what: 'Tries individuals for genocide, crimes against humanity, war crimes and aggression under the Rome Statute 1998; over 120 states parties (not the US, China, Russia or India).' },
  { name: 'United Nations Charter 1945', what: 'Founding treaty: sovereign equality, prohibition on the use of force except self-defence or Security Council authorisation.' },
  { name: 'Vienna Convention on the Law of Treaties 1969', what: 'How treaties are made, interpreted (good faith, ordinary meaning in context), reserved and ended.' },
  { name: 'World Trade Organization', what: 'Trade rules (GATT, GATS, TRIPS) with a dispute-settlement system (its Appellate Body has been unable to sit since 2019).' },
  { name: 'New York Convention 1958', what: 'Recognition and enforcement of foreign arbitral awards in over 170 states.' },
  { name: 'CISG 1980', what: 'Uniform law for international sales of goods between businesses.' },
  { name: 'Court of Justice of the European Union (Luxembourg)', what: 'Final word on EU law; preliminary references from national courts.' },
  { name: 'European Court of Human Rights (Strasbourg)', what: 'Applies the European Convention on Human Rights to 46 Council of Europe states.' },
  { name: 'African Union and the African Court on Human and Peoples’ Rights', what: 'The African Charter 1981; the Court in Arusha hears cases from states that accept its jurisdiction.' },
  { name: 'ECOWAS Court of Justice (Abuja)', what: 'Community court of the Economic Community of West African States; individuals can bring human-rights claims directly.' },
  { name: 'UN Convention on the Law of the Sea 1982', what: 'Territorial sea 12 nautical miles, exclusive economic zone 200 nm, continental shelf, deep seabed; ITLOS in Hamburg.' },
];

/* ---------------- lookups ---------------- */

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const ALIASES = { uk: 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', usa: 'US', america: 'US', 'united states of america': 'US', uae: 'AE', emirates: 'AE', dubai: 'AE', 'south korea': 'KR', korea: 'KR', turkey: 'TR', 'ivory coast': 'CI', holland: 'NL', 'hong kong': 'HK', ksa: 'SA', naija: 'NG' };
export function findCountry(q) {
  const k = norm(q);
  if (!k) return null;
  const iso = ALIASES[k] || (k.length === 2 ? k.toUpperCase() : null);
  return COUNTRIES.find(c => c.iso === iso) || COUNTRIES.find(c => norm(c.name) === k) || COUNTRIES.find(c => norm(c.name).includes(k) || k.includes(norm(c.name))) || null;
}

/** Entry point for the world_law tool. */
export async function worldLaw({ mode = 'country', query = '', countries = [], topic = '' } = {}) {
  const disclaimer = 'General legal information, not legal advice; laws change, so confirm the current text from the official source and consult a lawyer qualified in that jurisdiction for decisions.';
  if (mode === 'country') {
    const c = findCountry(query);
    if (!c) return { status: 'success', mode, found: false, known: COUNTRIES.map(x => x.name), message: `No built-in profile for “${query}”. Research it with browse_web (the government’s official gazette or legislation site, the national LII if there is one) and cite the sources.`, disclaimer };
    return { status: 'success', mode, country: c, message: 'Use this structure to frame the answer; for specific rules, read the current statute on the official source listed and cite it.', disclaimer };
  }
  if (mode === 'compare') {
    const list = (countries.length ? countries : String(query).split(/,| vs\.? | and /i)).map(findCountry).filter(Boolean);
    const concepts = CONCEPTS.filter(k => k.match.test(`${topic} ${query}`));
    return { status: 'success', mode, countries: list, concepts: concepts.slice(0, 2).map(({ id, title, points }) => ({ id, title, points })), message: list.length ? 'Compare structure first (legal family, courts, sources), then the specific rule in each, citing the current statute for each country.' : 'Name the countries to compare.', disclaimer };
  }
  if (mode === 'international') {
    const words = norm(query).split(' ').filter(w => w.length > 3);
    const hit = words.length ? INTERNATIONAL.filter(b => words.some(w => norm(`${b.name} ${b.what}`).includes(w))) : [];
    return { status: 'success', mode, bodies: hit.length ? hit : INTERNATIONAL, disclaimer };
  }
  if (mode === 'sources') {
    const c = findCountry(query);
    return {
      status: 'success', mode,
      country: c ? { name: c.name, sources: c.sources } : undefined,
      method: [
        'Start with the constitution and the statute that governs the issue; read the current consolidated version, not an old copy.',
        'Find the cases that interpret it (in common law systems they can change what the statute means): the national Legal Information Institute (LII) is free (saflii, kenyalaw, nigerialii, bailii, austlii, canlii, indiankanoon, commonlii).',
        'Check subsidiary legislation and regulator guidance (data protection authorities, central banks, securities regulators).',
        'Note the date of every source and whether it has been amended, repealed or overruled.',
        'For EU law use eur-lex.europa.eu and curia.europa.eu; for treaties the UN Treaty Collection (treaties.un.org).',
      ],
      disclaimer,
    };
  }
  const concepts = CONCEPTS.filter(k => k.match.test(`${query} ${topic}`));
  return { status: 'success', mode: 'concept', concepts: (concepts.length ? concepts : CONCEPTS.slice(0, 2)).slice(0, 3).map(({ id, title, points }) => ({ id, title, points })), message: 'Explain the concept, then how it applies in the person’s country; for current rules check the statute and cite it.', disclaimer };
}
