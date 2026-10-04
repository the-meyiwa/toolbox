/* ============================================================
   Medicine for the Assistant: anatomy in context, clinical
   reasoning, drugs, procedures and the numbers clinicians use.

   medicalReference() answers in five ways:
   - topic:       reference notes (frameworks, red flags, pitfalls);
   - lab / vitals: adult reference ranges with what high and low suggest;
   - drug:        a drug or class: mechanism, uses, key adverse effects,
                  contraindications, monitoring;
   - interactions: checks a list of drugs against the high-risk pairs
                  every prescriber is taught to catch;
   - procedure:   indications, contraindications, steps, complications;
   - calc:        BMI, BSA, creatinine clearance, MAP, corrected calcium,
                  anion gap, QTc, paediatric weight, fluids, GCS, CURB-65,
                  CHA2DS2-VASc, Wells (PE), units of alcohol.
   Facts here are for education and decision support. The notes tell
   the model when a person needs urgent care, and that doses and
   ranges vary by lab, country and patient.
   ============================================================ */

const T = (id, title, match, points, red = []) => ({ id, title, match, points, red });

export const MED_TOPICS = [
  T('history', 'Taking a history and examining', /\bhistory|socrates|examin|clerk|present(ing)? complaint|assessment\b/i, [
    'Structure: presenting complaint, history of the presenting complaint, past medical and surgical history, drugs and allergies, family history, social history (smoking, alcohol, occupation, home), systems review.',
    'Pain with SOCRATES: Site, Onset, Character, Radiation, Associated symptoms, Timing, Exacerbating and relieving factors, Severity (0–10).',
    'Examination order: general inspection, hands, vital signs, then the system: inspection, palpation, percussion, auscultation.',
    'ICE: ask the patient’s Ideas, Concerns and Expectations; it changes what a good explanation looks like.',
  ]),
  T('abcde', 'The acutely unwell patient (ABCDE)', /\babcde|acutely unwell|deteriorat|emergency|resuscitat|collaps|unconscious|shock\b|sepsis/i, [
    'Airway (talking? noises? obstruction), Breathing (rate, SpO2, work of breathing, chest), Circulation (pulse, BP, capillary refill > 2 s, urine output), Disability (AVPU or GCS, glucose, pupils), Exposure (rash, bleeding, temperature).',
    'Treat as you find: oxygen to target SpO2 94–98% (88–92% in chronic CO2 retainers), IV access with bloods and lactate, fluid bolus 500 ml crystalloid in adults if hypotensive (reassess after each), check glucose early.',
    'Sepsis: suspected infection plus organ dysfunction. Within the first hour: blood cultures, lactate, broad-spectrum antibiotics, fluids if hypotensive or lactate ≥ 4, monitor urine output.',
    'Early warning scores (NEWS2) combine RR, SpO2, BP, pulse, consciousness and temperature; a score of 5 or more, or 3 in any one parameter, needs urgent review.',
  ], ['Unresponsive or not breathing normally: call emergency services (112 in Nigeria and the EU, 911 in North America, 999 in the UK) and start CPR']),
  T('bls', 'Basic life support and CPR', /\bcpr|bls|cardiac arrest|chest compression|defibrillat|aed\b|resuscitation/i, [
    'Adult BLS: check response and breathing (no more than 10 s), call for help and an AED, 30 compressions to 2 breaths, rate 100–120/min, depth 5–6 cm, full recoil, minimal pauses.',
    'Attach the AED as soon as it arrives and follow its prompts; shockable rhythms are VF and pulseless VT.',
    'Children: 5 rescue breaths first, then 15:2 (healthcare providers) at a third of the chest depth; infants with two fingers or two thumbs.',
    'Choking adult: encourage coughing; if ineffective, 5 back blows then 5 abdominal thrusts, repeated; start CPR if they become unresponsive.',
  ]),
  T('chest-pain', 'Chest pain', /\bchest pain|angina|heart attack|myocardial|acs\b|stemi|pericard|aortic dissection|pulmonary embol/i, [
    'Life-threatening causes first: acute coronary syndrome, aortic dissection, pulmonary embolism, tension pneumothorax, oesophageal rupture, tamponade.',
    'ACS: central crushing pain radiating to the arm or jaw, sweating, nausea; ECG within 10 minutes and troponin. STEMI needs reperfusion (PCI within 120 minutes of diagnosis, else thrombolysis).',
    'Dissection: tearing pain to the back, unequal arm pressures, widened mediastinum. PE: pleuritic pain, breathlessness, tachycardia, risk factors (Wells score, D-dimer if low probability, CTPA).',
    'Common benign causes: musculoskeletal (reproducible on pressing), reflux, anxiety; they are diagnoses of exclusion.',
  ], ['Chest pain with sweating, breathlessness, fainting or pain spreading to the arm or jaw: emergency care now']),
  T('headache', 'Headache', /\bheadache|migraine|cluster|meningit|subarachnoid|head pain/i, [
    'Primary: tension-type (band-like, bilateral), migraine (unilateral, throbbing, nausea, photophobia, with or without aura), cluster (severe orbital pain, tearing, attacks of 15–180 minutes).',
    'Medication-overuse headache: analgesics on 10–15 or more days a month; treatment is withdrawal.',
    'Migraine: simple analgesic plus antiemetic, or a triptan early in the attack; prevention with propranolol, amitriptyline or topiramate if frequent.',
  ], ['Thunderclap (worst ever, peak within a minute), fever with neck stiffness or rash, new neurological deficit, headache after head injury, papilloedema, new headache over 50 with jaw claudication, or in pregnancy or immunosuppression: urgent assessment']),
  T('abdominal-pain', 'Abdominal pain', /\babdominal pain|stomach pain|appendic|cholecyst|pancreatit|bowel obstruct|ectopic|peritonit|belly/i, [
    'Think by region: right upper quadrant (biliary, hepatitis), epigastric (peptic ulcer, pancreatitis, MI), right iliac fossa (appendicitis, ovarian, ectopic), left iliac fossa (diverticulitis), loin to groin (renal colic), diffuse (obstruction, ischaemia, peritonitis).',
    'Every woman of reproductive age with abdominal pain needs a pregnancy test: ectopic pregnancy can kill.',
    'Appendicitis: periumbilical pain moving to the right iliac fossa, anorexia, fever, rebound tenderness; Alvarado score helps.',
    'Pancreatitis: severe epigastric pain to the back, vomiting; lipase or amylase over 3× normal; causes include gallstones and alcohol.',
  ], ['Rigid abdomen, vomiting blood, black stools, severe pain with fainting, pain in pregnancy: emergency care']),
  T('fever', 'Fever and infection (including tropical)', /\bfever|malaria|typhoid|dengue|lassa|infection|pyrexia|temperature|antibiotic/i, [
    'In malaria-endemic areas (all of Nigeria), any fever needs a malaria test (RDT or blood film) before treatment. Uncomplicated falciparum malaria: an artemisinin combination (artemether–lumefantrine). Severe malaria: IV artesunate.',
    'Typhoid: stepwise fever, abdominal pain, relative bradycardia; diagnose with blood culture (the Widal test is unreliable).',
    'Lassa fever (West Africa): fever, sore throat, bleeding in severe cases; isolate and notify; ribavirin early.',
    'Antibiotic stewardship: treat bacterial infections, not viral ones; take cultures before starting where possible; review at 48–72 hours.',
  ], ['Fever with confusion, stiff neck, non-blanching rash, difficulty breathing, bleeding, or in an infant under 3 months: urgent care']),
  T('diabetes', 'Diabetes', /\bdiabet|glucose|hba1c|insulin|metformin|hypoglyc|hyperglyc|dka\b/i, [
    'Diagnosis: fasting glucose ≥ 7.0 mmol/L (126 mg/dL), 2-hour OGTT ≥ 11.1 mmol/L (200 mg/dL), HbA1c ≥ 48 mmol/mol (6.5%), or random ≥ 11.1 with symptoms.',
    'Type 2 first line: lifestyle plus metformin; add SGLT2 inhibitors (heart failure, kidney disease) or GLP-1 agonists (weight, cardiovascular disease) by comorbidity. Typical HbA1c target about 53 mmol/mol (7%), individualised.',
    'Hypoglycaemia (< 4 mmol/L): 15–20 g fast carbohydrate, recheck in 15 minutes; if unconscious, IM glucagon or IV glucose.',
    'DKA: glucose > 11, ketones > 3 mmol/L, pH < 7.3; fluids, fixed-rate insulin, potassium replacement.',
  ]),
  T('hypertension', 'Hypertension and cardiovascular risk', /\bhypertension|blood pressure|bp\b|antihypertens|cholesterol|statin|cardiovascular risk/i, [
    'Stage 1 from about 140/90 in clinic (135/85 at home); confirm with ambulatory or home readings.',
    'First line: ACE inhibitor or ARB (under 55 and not of Black African or African-Caribbean origin), or a calcium-channel blocker (55 and over, or Black African or African-Caribbean origin); then combine, then add a thiazide-like diuretic.',
    'Lifestyle: salt under 5–6 g/day, weight loss, exercise, less alcohol, stop smoking.',
    'Statins for secondary prevention and for high 10-year risk; check liver tests and ask about muscle pain.',
  ], ['BP over 180/120 with chest pain, breathlessness, confusion or visual loss: emergency']),
  T('pharmacology', 'How drugs work (pharmacology)', /\bpharmacolog|pharmacokinet|half[- ]life|bioavailab|agonist|antagonist|receptor|dose|therapeutic index/i, [
    'Pharmacokinetics is what the body does to the drug (absorption, distribution, metabolism, excretion); pharmacodynamics is what the drug does to the body.',
    'Steady state takes about 4–5 half-lives; a loading dose reaches it sooner. Half-life = 0.693 × Vd / clearance.',
    'Narrow therapeutic index drugs need level monitoring: digoxin, lithium, phenytoin, aminoglycosides, vancomycin, theophylline, warfarin (INR), ciclosporin, tacrolimus.',
    'CYP450: inhibitors (clarithromycin, erythromycin, ketoconazole, fluconazole, ritonavir, grapefruit, amiodarone) raise levels of substrates; inducers (rifampicin, carbamazepine, phenytoin, St John’s wort, alcohol long-term) lower them.',
    'Elderly and renal or hepatic impairment change dosing; always check renal function before nephrotoxic or renally cleared drugs.',
  ]),
  T('procedures', 'Clinical procedures (overview)', /\bprocedure|surgery|operation|cannul|catheter|lumbar puncture|intubat|suture|biopsy|endoscop|caesarean|appendicectomy/i, [
    'Every procedure: confirm indication and consent (benefits, risks, alternatives), check contraindications and bleeding risk, aseptic technique, the WHO surgical safety checklist in theatre, and document.',
    'Use medical_reference with mode "procedure" for the steps and complications of a specific procedure.',
  ]),
  T('pregnancy', 'Pregnancy and obstetrics', /\bpregnan|antenatal|obstetric|labou?r\b|pre-?eclampsia|trimester|postpartum|miscarriage/i, [
    'Folic acid 400 µg daily before conception to 12 weeks (5 mg if high risk); iron and antimalarial prophylaxis (IPTp-SP) in endemic areas.',
    'Pre-eclampsia: BP ≥ 140/90 after 20 weeks with proteinuria or organ dysfunction; magnesium sulfate prevents eclamptic seizures; delivery is the cure.',
    'Avoid in pregnancy unless specialist-advised: ACE inhibitors/ARBs, warfarin (first trimester), isotretinoin, valproate, tetracyclines, methotrexate, statins.',
  ], ['Bleeding, severe headache with visual change, reduced fetal movements, waters breaking early, or seizures: urgent care']),
  T('paediatrics', 'Children', /\bchild|infant|baby|paediatric|pediatric|neonat|toddler|vaccin|immunis/i, [
    'Weight estimate (APLS, 1–10 years): (age + 4) × 2 kg. Doses are weight-based: always check the formulary.',
    'Dehydration signs: sunken eyes, reduced tears, dry mouth, reduced urine, lethargy; oral rehydration solution plus zinc for diarrhoea.',
    'Aspirin is avoided under 16 (Reye’s syndrome); codeine is avoided under 12.',
  ], ['Infant under 3 months with fever, a child who is floppy, hard to wake, breathing fast or grunting, non-blanching rash, or not feeding: urgent care']),
  T('mental-health', 'Mental health', /\bdepress|anxiety|mental health|suicid|psychos|bipolar|ssri|antidepress|panic|schizophren/i, [
    'Depression: low mood or loss of interest for 2 weeks with sleep, appetite, energy, concentration or guilt symptoms; PHQ-9 grades severity.',
    'Talking therapies (CBT) for mild to moderate; SSRIs (sertraline, fluoxetine) for moderate to severe; review in 2–4 weeks, warn about early worsening of anxiety and, in young people, suicidal thoughts.',
    'Never combine SSRIs or SNRIs with MAOIs or linezolid (serotonin syndrome).',
  ], ['Thoughts of suicide or self-harm: stay with the person, remove means, contact emergency services or a crisis line now']),
];

/* ---------------- reference ranges (adult; vary by lab) ---------------- */

export const LABS = {
  haemoglobin: { name: 'Haemoglobin', range: 'Men 130–180 g/L (13–18 g/dL); women 115–165 g/L (11.5–16.5 g/dL)', low: 'anaemia: iron deficiency, blood loss, chronic disease, B12/folate deficiency, haemolysis, sickle cell', high: 'polycythaemia, dehydration, smoking, chronic hypoxia' },
  wbc: { name: 'White cell count', range: '4.0–11.0 × 10⁹/L', low: 'viral infection, bone marrow suppression, drugs (chemotherapy, carbimazole), HIV', high: 'bacterial infection, inflammation, steroids, leukaemia' },
  platelets: { name: 'Platelets', range: '150–400 × 10⁹/L', low: 'ITP, dengue, sepsis, DIC, heparin (HIT), marrow failure, liver disease', high: 'reactive (infection, iron deficiency, after surgery), myeloproliferative disease' },
  mcv: { name: 'Mean cell volume', range: '80–100 fL', low: 'iron deficiency, thalassaemia', high: 'B12 or folate deficiency, alcohol, liver disease, hypothyroidism' },
  sodium: { name: 'Sodium', range: '135–145 mmol/L', low: 'SIADH, diuretics, vomiting/diarrhoea, heart/liver/kidney failure, water excess; correct slowly (≤ 10 mmol/L per 24 h)', high: 'dehydration, diabetes insipidus' },
  potassium: { name: 'Potassium', range: '3.5–5.3 mmol/L', low: 'diuretics, vomiting, diarrhoea, insulin, alkalosis', high: 'kidney injury, ACE inhibitors/ARBs, spironolactone, DKA, haemolysed sample; > 6.5 or ECG changes is an emergency' },
  urea: { name: 'Urea', range: '2.5–7.8 mmol/L', low: 'low protein intake, liver disease, pregnancy', high: 'dehydration, kidney injury, upper GI bleeding, high protein' },
  creatinine: { name: 'Creatinine', range: 'Men 60–110 µmol/L; women 45–90 µmol/L (about 0.7–1.2 mg/dL)', low: 'low muscle mass', high: 'acute kidney injury or chronic kidney disease, dehydration, muscle breakdown' },
  egfr: { name: 'eGFR', range: '≥ 90 mL/min/1.73 m² normal; 60–89 mildly reduced; < 60 for 3 months is CKD', low: 'kidney disease: adjust renally cleared drugs', high: '' },
  glucose_fasting: { name: 'Fasting glucose', range: '3.9–5.5 mmol/L (70–99 mg/dL); 5.6–6.9 impaired; ≥ 7.0 diabetes', low: 'hypoglycaemia: insulin or sulfonylureas, alcohol, liver failure, adrenal insufficiency', high: 'diabetes, stress, steroids' },
  hba1c: { name: 'HbA1c', range: '< 42 mmol/mol (6.0%); 42–47 pre-diabetes; ≥ 48 (6.5%) diabetes', low: '', high: 'diabetes; unreliable with haemoglobin variants (sickle trait), anaemia, recent transfusion' },
  alt: { name: 'ALT', range: '7–56 U/L', low: '', high: 'hepatocellular injury: hepatitis (viral, alcohol, fatty liver), drugs (paracetamol), ischaemia' },
  alp: { name: 'Alkaline phosphatase', range: '30–130 U/L', low: '', high: 'cholestasis (with raised GGT), bone disease, pregnancy, growing children' },
  bilirubin: { name: 'Bilirubin', range: '3–21 µmol/L (0.2–1.2 mg/dL)', low: '', high: 'haemolysis, Gilbert’s, hepatitis, biliary obstruction' },
  albumin: { name: 'Albumin', range: '35–50 g/L', low: 'malnutrition, liver disease, nephrotic syndrome, inflammation', high: 'dehydration' },
  crp: { name: 'C-reactive protein', range: '< 5 mg/L', low: '', high: 'infection or inflammation (very high, > 100, often bacterial)' },
  tsh: { name: 'TSH', range: '0.4–4.0 mU/L', low: 'hyperthyroidism (or over-replacement)', high: 'hypothyroidism (or under-replacement)' },
  inr: { name: 'INR', range: '0.8–1.2 off anticoagulants; target 2–3 on warfarin for most indications (2.5–3.5 for mechanical mitral valves)', low: '', high: 'warfarin, liver disease, vitamin K deficiency, DIC' },
  troponin: { name: 'Troponin', range: 'Below the assay’s 99th centile (lab-specific)', low: '', high: 'myocardial injury: MI, myocarditis, PE, sepsis, kidney disease; the rise and fall matters' },
  d_dimer: { name: 'D-dimer', range: 'Below the lab cut-off (often < 500 ng/mL FEU; age-adjusted over 50: age × 10)', low: 'with low clinical probability, rules out VTE', high: 'non-specific: VTE, infection, pregnancy, surgery, cancer' },
  cholesterol: { name: 'Total cholesterol', range: 'Desirable < 5.0 mmol/L (< 200 mg/dL); LDL < 3.0 (< 116 mg/dL), lower in high risk', low: '', high: 'cardiovascular risk: lifestyle, statins' },
  calcium: { name: 'Calcium (adjusted)', range: '2.2–2.6 mmol/L', low: 'vitamin D deficiency, hypoparathyroidism, kidney disease, pancreatitis', high: 'hyperparathyroidism, malignancy, vitamin D excess' },
  lactate: { name: 'Lactate', range: '< 2 mmol/L', low: '', high: 'hypoperfusion (sepsis, shock), metformin, seizures; ≥ 4 is severe' },
  ferritin: { name: 'Ferritin', range: 'Men 30–400 µg/L; women 15–150 µg/L', low: 'iron deficiency', high: 'inflammation, iron overload, liver disease' },
  psa: { name: 'PSA', range: 'Age-specific (about < 3–4 ng/mL in men 50–69)', low: '', high: 'prostate cancer, BPH, prostatitis, recent ejaculation or catheter' },
};

export const VITALS = {
  adult: 'Heart rate 60–100/min; respiratory rate 12–20/min; BP about 90/60 to 120/80 (hypertension from 140/90 in clinic); SpO2 ≥ 95% (88–92% target in some COPD); temperature 36.1–37.2 °C (fever ≥ 38.0 °C); capillary refill < 2 s.',
  child_1_5: 'Heart rate 80–140/min; respiratory rate 20–30/min; systolic BP about 80–100 mmHg.',
  child_5_12: 'Heart rate 70–120/min; respiratory rate 18–25/min; systolic BP about 90–110 mmHg.',
  infant: 'Heart rate 100–160/min; respiratory rate 30–50/min; systolic BP about 70–90 mmHg.',
  neonate: 'Heart rate 110–160/min; respiratory rate 40–60/min.',
};

/* ---------------- drugs ---------------- */

const D = (name, cls, mech, uses, ae, ci, monitor = '', aliases = []) => ({ name, cls, mech, uses, ae, ci, monitor, aliases });
export const DRUGS = [
  D('Paracetamol', 'Analgesic/antipyretic', 'Central COX inhibition; exact mechanism uncertain', 'Pain, fever', 'Rare at normal doses; overdose causes liver failure (treat with N-acetylcysteine)', 'Severe liver disease; adult maximum 4 g/day (lower if under 50 kg, alcohol excess or liver disease)', '', ['acetaminophen', 'panadol', 'tylenol']),
  D('Ibuprofen', 'NSAID', 'Reversible COX-1/COX-2 inhibition', 'Pain, inflammation, fever', 'GI bleeding and ulcers, kidney injury, raised BP, asthma worsening, cardiovascular risk', 'Active peptic ulcer, severe heart failure, late pregnancy, CKD; caution with anticoagulants, ACEi + diuretic ("triple whammy")', 'Renal function in long-term use', ['nurofen', 'advil', 'brufen']),
  D('Diclofenac', 'NSAID', 'COX inhibition', 'Pain, inflammation', 'As other NSAIDs; higher cardiovascular risk', 'Ischaemic heart disease, heart failure, stroke, peptic ulcer', '', ['voltaren', 'cataflam']),
  D('Aspirin', 'Antiplatelet/NSAID', 'Irreversible COX-1 inhibition (low dose: thromboxane A2)', 'Secondary prevention of MI and stroke (75–100 mg); ACS loading 300 mg', 'GI bleeding, tinnitus in overdose, asthma', 'Under 16 (Reye’s), active bleeding, haemophilia', ''),
  D('Morphine', 'Opioid analgesic', 'μ-opioid receptor agonist', 'Severe pain, palliative care, breathlessness at end of life', 'Respiratory depression, constipation, nausea, sedation, dependence', 'Respiratory depression, head injury (relative); reduce in kidney impairment', 'Respiratory rate, sedation; naloxone reverses', ['opioid']),
  D('Tramadol', 'Opioid analgesic', 'Weak μ agonist plus serotonin/noradrenaline reuptake inhibition', 'Moderate pain', 'Nausea, dizziness, seizures, serotonin syndrome with SSRIs, dependence (widely misused)', 'Epilepsy, with MAOIs; caution with SSRIs', ''),
  D('Amoxicillin', 'Penicillin antibiotic', 'Inhibits bacterial cell-wall synthesis', 'Respiratory, ear, urinary infections; H. pylori', 'Rash, diarrhoea, anaphylaxis in penicillin allergy', 'Penicillin allergy', '', ['penicillin', 'augmentin', 'co-amoxiclav']),
  D('Ciprofloxacin', 'Fluoroquinolone antibiotic', 'Inhibits DNA gyrase and topoisomerase IV', 'Urinary and GI infections, typhoid (resistance common)', 'Tendinopathy and rupture, QT prolongation, C. difficile, seizures, aortic aneurysm', 'Children (relative), with QT drugs; avoid with tizanidine', ''),
  D('Metronidazole', 'Nitroimidazole antibiotic', 'DNA damage in anaerobes and protozoa', 'Anaerobic infections, C. difficile, trichomonas, amoebiasis, bacterial vaginosis', 'Metallic taste, nausea, disulfiram-like reaction with alcohol, neuropathy', 'Alcohol during and 48 h after; raises warfarin effect', '', ['flagyl']),
  D('Clarithromycin', 'Macrolide antibiotic', 'Inhibits 50S ribosome', 'Respiratory infections, H. pylori', 'GI upset, QT prolongation; strong CYP3A4 inhibitor', 'With simvastatin, ergotamine, some antiarrhythmics', '', ['azithromycin', 'erythromycin', 'macrolide']),
  D('Doxycycline', 'Tetracycline antibiotic', 'Inhibits 30S ribosome', 'Respiratory infections, malaria prophylaxis, chlamydia, acne, Lyme', 'Photosensitivity, oesophagitis (take upright with water), tooth discolouration', 'Pregnancy, children under 12', ''),
  D('Artemether–lumefantrine', 'Antimalarial (ACT)', 'Artemisinin peroxide damage plus long-acting partner drug', 'Uncomplicated falciparum malaria', 'Headache, dizziness, QT prolongation', 'First trimester (relative, guideline-dependent); take with fatty food', '', ['coartem', 'act', 'artemether']),
  D('Artesunate', 'Antimalarial', 'Artemisinin derivative', 'Severe malaria (IV/IM), then complete with an oral ACT', 'Delayed haemolysis', '', 'Haemoglobin 1–4 weeks after'),
  D('Metformin', 'Biguanide', 'Reduces hepatic glucose output, improves insulin sensitivity', 'Type 2 diabetes first line; PCOS', 'GI upset, B12 deficiency, lactic acidosis (rare)', 'eGFR < 30; withhold for iodinated contrast and acute illness (dehydration)', 'Renal function, B12'),
  D('Insulin', 'Hormone', 'Activates insulin receptors; glucose uptake', 'Type 1 diabetes, type 2 when others fail, DKA, hyperkalaemia', 'Hypoglycaemia, weight gain, lipohypertrophy at injection sites', '', 'Blood glucose; rotate sites'),
  D('Glibenclamide', 'Sulfonylurea', 'Closes β-cell K-ATP channels to release insulin', 'Type 2 diabetes', 'Hypoglycaemia (prolonged), weight gain', 'Elderly and kidney disease (prefer gliclazide)', '', ['gliclazide', 'sulfonylurea']),
  D('Amlodipine', 'Calcium-channel blocker (dihydropyridine)', 'Blocks L-type calcium channels in vascular smooth muscle', 'Hypertension, angina', 'Ankle swelling, flushing, headache', 'Cardiogenic shock, severe aortic stenosis', ''),
  D('Lisinopril', 'ACE inhibitor', 'Blocks angiotensin II formation', 'Hypertension, heart failure, after MI, diabetic kidney disease', 'Dry cough, hyperkalaemia, kidney injury, angioedema', 'Pregnancy, bilateral renal artery stenosis, history of angioedema', 'U&E before and 1–2 weeks after starting', ['ramipril', 'enalapril', 'captopril', 'ace inhibitor']),
  D('Losartan', 'Angiotensin receptor blocker', 'Blocks AT1 receptors', 'Hypertension, heart failure (ACEi cough)', 'Hyperkalaemia, kidney injury, dizziness', 'Pregnancy', 'U&E', ['valsartan', 'candesartan', 'arb']),
  D('Bisoprolol', 'Beta-blocker', 'β1 blockade: slows heart rate, reduces contractility', 'Angina, heart failure, AF rate control, after MI', 'Fatigue, cold hands, bradycardia, bronchospasm', 'Asthma (non-selective especially), heart block, acute decompensated heart failure', 'Heart rate, BP', ['atenolol', 'propranolol', 'metoprolol', 'beta blocker']),
  D('Furosemide', 'Loop diuretic', 'Blocks Na-K-2Cl in the loop of Henle', 'Oedema, heart failure, pulmonary oedema', 'Low potassium, sodium and magnesium; dehydration; gout; ototoxicity at high IV doses', 'Anuria, severe hypokalaemia', 'U&E', ['lasix']),
  D('Hydrochlorothiazide', 'Thiazide diuretic', 'Blocks Na-Cl in the distal tubule', 'Hypertension, oedema', 'Low sodium and potassium, high calcium, gout, raised glucose', 'Gout, Addison’s', 'U&E', ['bendroflumethiazide', 'indapamide', 'thiazide']),
  D('Spironolactone', 'Potassium-sparing diuretic', 'Aldosterone antagonist', 'Heart failure, resistant hypertension, ascites, hyperaldosteronism', 'Hyperkalaemia, gynaecomastia', 'Hyperkalaemia, Addison’s', 'Potassium'),
  D('Atorvastatin', 'Statin', 'HMG-CoA reductase inhibition', 'Lipid lowering, cardiovascular prevention', 'Muscle pain, myopathy/rhabdomyolysis (rare), raised liver enzymes', 'Pregnancy, active liver disease; interactions with macrolides, fibrates', 'Lipids, liver tests at baseline', ['simvastatin', 'rosuvastatin', 'statin']),
  D('Warfarin', 'Vitamin K antagonist', 'Blocks synthesis of factors II, VII, IX, X', 'AF, VTE, mechanical heart valves', 'Bleeding; many interactions (antibiotics, NSAIDs, alcohol, diet)', 'Pregnancy (first trimester), active bleeding', 'INR', ['coumadin']),
  D('Apixaban', 'Direct oral anticoagulant (factor Xa inhibitor)', 'Inhibits factor Xa', 'AF stroke prevention, VTE treatment and prevention', 'Bleeding', 'Active bleeding, mechanical valves, severe liver disease; dose by age, weight, creatinine', 'Renal function', ['rivaroxaban', 'edoxaban', 'dabigatran', 'doac', 'noac']),
  D('Heparin', 'Anticoagulant', 'Potentiates antithrombin', 'VTE treatment and prophylaxis, ACS', 'Bleeding, heparin-induced thrombocytopenia, hyperkalaemia', 'Active bleeding, HIT', 'Platelets; APTT for unfractionated', ['enoxaparin', 'lmwh']),
  D('Omeprazole', 'Proton-pump inhibitor', 'Irreversibly blocks H+/K+ ATPase', 'Reflux, peptic ulcer, H. pylori, NSAID gastroprotection', 'Headache, diarrhoea, C. difficile, low magnesium, fractures (long term)', 'Reduces clopidogrel activation (prefer pantoprazole)', '', ['esomeprazole', 'pantoprazole', 'lansoprazole', 'ppi']),
  D('Salbutamol', 'Short-acting β2 agonist', 'Bronchodilation', 'Asthma and COPD relief', 'Tremor, tachycardia, low potassium', '', '', ['ventolin', 'albuterol']),
  D('Prednisolone', 'Corticosteroid', 'Glucocorticoid receptor agonist: anti-inflammatory, immunosuppressive', 'Asthma and COPD exacerbations, inflammatory disease, autoimmune disease', 'Hyperglycaemia, infection, mood change, osteoporosis, adrenal suppression (do not stop abruptly after > 3 weeks)', 'Systemic infection (unless treated)', 'Glucose, BP', ['dexamethasone', 'hydrocortisone', 'steroid']),
  D('Sertraline', 'SSRI antidepressant', 'Selective serotonin reuptake inhibition', 'Depression, anxiety disorders, OCD, PTSD', 'Nausea, insomnia, sexual dysfunction, hyponatraemia (elderly), bleeding with NSAIDs', 'With MAOIs (serotonin syndrome)', '', ['fluoxetine', 'citalopram', 'escitalopram', 'ssri']),
  D('Amitriptyline', 'Tricyclic antidepressant', 'Serotonin and noradrenaline reuptake inhibition; anticholinergic', 'Neuropathic pain, migraine prevention (low dose), depression', 'Drowsiness, dry mouth, constipation, urinary retention; very toxic in overdose (arrhythmia)', 'Recent MI, arrhythmia, with MAOIs', ''),
  D('Levothyroxine', 'Thyroid hormone', 'Replaces T4', 'Hypothyroidism', 'Symptoms of over-replacement (palpitations, AF, bone loss)', 'Take on an empty stomach, apart from iron and calcium', 'TSH 6–8 weeks after dose change'),
  D('Allopurinol', 'Xanthine oxidase inhibitor', 'Reduces uric acid production', 'Gout prevention, tumour lysis prevention', 'Rash (stop: risk of SJS), flare when starting', 'With azathioprine or mercaptopurine (toxicity)', 'Urate'),
  D('Methotrexate', 'Antimetabolite (DMARD)', 'Dihydrofolate reductase inhibition', 'Rheumatoid arthritis, psoriasis, some cancers', 'Bone marrow suppression, liver toxicity, pneumonitis, mouth ulcers; weekly dosing (daily dosing errors kill)', 'Pregnancy, with trimethoprim/co-trimoxazole', 'FBC, liver and kidney function; folic acid on another day'),
  D('Clopidogrel', 'Antiplatelet (P2Y12 inhibitor)', 'Irreversible ADP-receptor blockade', 'ACS, stents, stroke prevention', 'Bleeding', 'Active bleeding; omeprazole reduces activation', '', ['ticagrelor', 'prasugrel']),
  D('Digoxin', 'Cardiac glycoside', 'Na/K-ATPase inhibition; vagal slowing of AV node', 'AF rate control, heart failure', 'Nausea, yellow vision, arrhythmias; toxicity worse with low potassium', 'Heart block, WPW', 'Levels, potassium, renal function'),
  D('Amiodarone', 'Antiarrhythmic (class III)', 'Potassium channel block (plus I, II, IV actions)', 'Ventricular and atrial arrhythmias', 'Thyroid dysfunction, lung fibrosis, liver toxicity, photosensitivity, QT prolongation; very long half-life', 'Many interactions (warfarin, digoxin, statins)', 'TFTs, LFTs, chest X-ray'),
  D('Lithium', 'Mood stabiliser', 'Uncertain; affects second messengers', 'Bipolar disorder', 'Tremor, polyuria, hypothyroidism, kidney impairment; toxicity (coarse tremor, confusion, ataxia)', 'With NSAIDs, ACEi, diuretics (raise levels); dehydration', 'Levels 12 h post-dose, U&E, TFTs'),
  D('Sildenafil', 'PDE5 inhibitor', 'Increases cGMP: vasodilation', 'Erectile dysfunction, pulmonary hypertension', 'Headache, flushing, hypotension, visual changes', 'With nitrates (severe hypotension)', '', ['tadalafil', 'viagra', 'cialis']),
  D('Glyceryl trinitrate', 'Nitrate', 'Nitric oxide donor: venodilation', 'Angina, acute heart failure', 'Headache, hypotension', 'With PDE5 inhibitors, hypotension, severe aortic stenosis', '', ['gtn', 'nitroglycerin', 'isosorbide', 'nitrate']),
  D('Ondansetron', 'Antiemetic (5-HT3 antagonist)', 'Blocks serotonin receptors in gut and CTZ', 'Nausea and vomiting (chemotherapy, post-op)', 'Constipation, headache, QT prolongation', 'Long QT', ''),
  D('Metoclopramide', 'Antiemetic (D2 antagonist)', 'Dopamine block; prokinetic', 'Nausea, gastroparesis', 'Extrapyramidal effects (young women), tardive dyskinesia', 'Bowel obstruction, Parkinson’s, under 18 (relative)', ''),
  D('Hydroxychloroquine', 'Antimalarial/DMARD', 'Raises lysosomal pH, immunomodulation', 'Lupus, rheumatoid arthritis', 'Retinopathy (long term), QT prolongation', '', 'Annual eye screening after 5 years'),
  D('Oral rehydration salts', 'Fluid/electrolyte', 'Sodium–glucose co-transport drives water absorption', 'Diarrhoeal dehydration (with zinc in children)', 'Vomiting if taken too fast', '', '', ['ors']),
];

/* High-risk pairs: [a, b, effect]. Matching uses names, classes and aliases. */
const PAIRS = [
  [['warfarin'], ['nsaid', 'ibuprofen', 'diclofenac', 'aspirin', 'naproxen'], 'Bleeding risk rises sharply; avoid or add gastroprotection and monitor closely.'],
  [['warfarin'], ['clarithromycin', 'erythromycin', 'metronidazole', 'ciprofloxacin', 'fluconazole', 'amiodarone', 'co-trimoxazole'], 'Raises INR (bleeding); check INR within days of starting.'],
  [['warfarin'], ['rifampicin', 'carbamazepine', 'phenytoin'], 'Lowers INR (clot risk); check INR.'],
  [['doac', 'apixaban', 'rivaroxaban', 'dabigatran', 'edoxaban'], ['nsaid', 'ibuprofen', 'diclofenac', 'aspirin', 'clopidogrel'], 'Additive bleeding risk.'],
  [['ssri', 'sertraline', 'fluoxetine', 'citalopram', 'escitalopram', 'snri', 'venlafaxine'], ['maoi', 'phenelzine', 'selegiline', 'linezolid', 'tramadol', 'triptan', 'sumatriptan'], 'Serotonin syndrome (agitation, hyperthermia, clonus): avoid MAOIs and linezolid entirely; caution with tramadol and triptans.'],
  [['ssri', 'sertraline', 'fluoxetine', 'citalopram'], ['nsaid', 'ibuprofen', 'aspirin', 'warfarin'], 'GI bleeding risk rises; consider a PPI.'],
  [['nitrate', 'glyceryl trinitrate', 'gtn', 'isosorbide'], ['pde5', 'sildenafil', 'tadalafil', 'vardenafil'], 'Profound, possibly fatal hypotension: contraindicated together.'],
  [['ace inhibitor', 'lisinopril', 'ramipril', 'enalapril', 'arb', 'losartan', 'valsartan'], ['spironolactone', 'potassium', 'amiloride', 'trimethoprim', 'eplerenone'], 'Hyperkalaemia; monitor potassium.'],
  [['ace inhibitor', 'lisinopril', 'ramipril', 'arb', 'losartan'], ['nsaid', 'ibuprofen', 'diclofenac'], 'Kidney injury, especially with a diuretic too ("triple whammy").'],
  [['statin', 'simvastatin', 'atorvastatin'], ['clarithromycin', 'erythromycin', 'itraconazole', 'ketoconazole', 'ritonavir', 'gemfibrozil', 'amiodarone'], 'Statin levels rise: myopathy and rhabdomyolysis; withhold the statin or switch.'],
  [['methotrexate'], ['trimethoprim', 'co-trimoxazole', 'nsaid', 'penicillin'], 'Methotrexate toxicity (marrow suppression); avoid trimethoprim.'],
  [['lithium'], ['nsaid', 'ibuprofen', 'ace inhibitor', 'arb', 'thiazide', 'diuretic'], 'Lithium levels rise into toxicity; check levels.'],
  [['digoxin'], ['amiodarone', 'verapamil', 'clarithromycin', 'diuretic', 'furosemide'], 'Digoxin toxicity (levels rise, or low potassium from diuretics).'],
  [['clopidogrel'], ['omeprazole', 'esomeprazole'], 'Reduced antiplatelet effect; use pantoprazole instead.'],
  [['allopurinol'], ['azathioprine', 'mercaptopurine'], 'Severe marrow toxicity; reduce the thiopurine dose greatly or avoid.'],
  [['metronidazole'], ['alcohol'], 'Disulfiram-like reaction (flushing, vomiting).'],
  [['qt', 'ciprofloxacin', 'clarithromycin', 'erythromycin', 'amiodarone', 'ondansetron', 'haloperidol', 'citalopram', 'artemether', 'hydroxychloroquine', 'methadone'], ['qt', 'ciprofloxacin', 'clarithromycin', 'erythromycin', 'amiodarone', 'ondansetron', 'haloperidol', 'citalopram', 'artemether', 'hydroxychloroquine', 'methadone'], 'Two QT-prolonging drugs: risk of torsades de pointes; check ECG and potassium/magnesium.'],
  [['opioid', 'morphine', 'tramadol', 'codeine', 'oxycodone', 'methadone'], ['benzodiazepine', 'diazepam', 'alprazolam', 'lorazepam', 'alcohol', 'gabapentin', 'pregabalin'], 'Respiratory depression and death; avoid or use lowest doses with monitoring.'],
  [['sulfonylurea', 'glibenclamide', 'gliclazide', 'insulin'], ['fluconazole', 'clarithromycin', 'alcohol', 'beta blocker'], 'Hypoglycaemia (beta-blockers mask its warning signs).'],
  [['levothyroxine'], ['iron', 'calcium', 'ferrous sulfate', 'antacid'], 'Reduced absorption: separate doses by 4 hours.'],
  [['oral contraceptive', 'pill', 'ethinylestradiol'], ['rifampicin', 'carbamazepine', 'phenytoin', 'efavirenz', 'st john'], 'Contraceptive failure: use another method.'],
];

/* ---------------- procedures ---------------- */

const P = (name, match, indications, contraindications, steps, complications) => ({ name, match, indications, contraindications, steps, complications });
export const PROCEDURES = [
  P('Peripheral IV cannulation', /cannul|iv line|drip|venflon/i, 'Fluids, drugs, blood products, blood sampling', 'Infection or injury at the site; avoid the arm with a fistula or after lymph node clearance', ['Explain and consent; hand hygiene; gloves', 'Tourniquet, choose a straight vein (forearm, dorsum of hand)', 'Clean with 2% chlorhexidine in alcohol and let it dry', 'Anchor the vein, insert bevel-up at 10–30°, watch for flashback, lower and advance 2 mm, advance the cannula off the needle', 'Release tourniquet, occlude, remove needle into sharps, cap, flush with saline, dress and date it'], 'Haematoma, phlebitis, infiltration, infection, arterial puncture'),
  P('Urinary catheterisation', /catheteri[sz]|foley|urinary catheter/i, 'Retention, accurate output monitoring in critical illness, surgery, some incontinence', 'Suspected urethral injury (blood at the meatus after trauma)', ['Consent; aseptic technique with sterile gloves and drape', 'Clean the meatus; instil lidocaine gel and wait', 'Insert until urine flows, then a little further (to the hilt in men)', 'Inflate the balloon with sterile water only once urine flows; withdraw gently until it seats', 'Attach the bag below bladder level; replace the foreskin (paraphimosis risk); document residual volume'], 'Infection (CAUTI), urethral trauma, false passage, paraphimosis'),
  P('Lumbar puncture', /lumbar puncture|spinal tap|\blp\b|csf/i, 'Suspected meningitis or subarachnoid haemorrhage (CT negative), CSF pressure, intrathecal drugs', 'Raised intracranial pressure or mass lesion (CT first if focal signs, papilloedema, reduced GCS), coagulopathy, infection at the site', ['Consent; lateral decubitus, knees to chest (or sitting)', 'Find L3/4 or L4/5 (iliac crests line up with L4)', 'Aseptic prep, local anaesthetic', 'Spinal needle in the midline, bevel up, aiming at the umbilicus; feel the give through the ligamentum flavum and dura; remove stylet', 'Measure opening pressure; collect samples in numbered tubes (cell count, protein, glucose with paired serum glucose, culture)'], 'Post-dural puncture headache, bleeding, infection, nerve root irritation, herniation if ICP is raised'),
  P('Endotracheal intubation', /intubat|endotracheal|airway management|rsi\b/i, 'Airway protection (GCS ≤ 8), respiratory failure, anaesthesia', 'Relative: predicted difficult airway without preparation (plan alternatives)', ['Prepare: suction, oxygen, bag-valve-mask, tubes, laryngoscope, bougie, capnography, drugs; assess the airway', 'Preoxygenate for 3 minutes', 'Rapid sequence induction: induction agent plus neuromuscular blocker', 'Laryngoscopy, pass the tube through the cords, inflate the cuff', 'Confirm with waveform capnography (the standard), equal chest movement, then secure and X-ray'], 'Oesophageal or bronchial intubation, hypoxia, aspiration, dental or airway trauma, hypotension'),
  P('Suturing a laceration', /sutur|stitch|laceration|wound closure/i, 'Clean lacerations within about 12–24 hours (longer on the face)', 'Heavily contaminated wounds, animal bites (often left open), tendon or nerve injury needing a specialist', ['Assess neurovascular status and tendons; anaesthetise (lidocaine with adrenaline except digits and nose tips by older teaching)', 'Irrigate generously, debride, explore for foreign bodies', 'Simple interrupted sutures: enter at 90°, equal bites, evert the edges, tie without strangulating', 'Dress; tetanus status', 'Removal: face 3–5 days, scalp 7–10, trunk and arms 7–14, legs and over joints 10–14'], 'Infection, dehiscence, scarring, missed foreign body'),
  P('Nasogastric tube insertion', /nasogastric|ng tube|ryle/i, 'Feeding, drainage in obstruction, medication', 'Base of skull fracture, recent nasal surgery, severe oesophageal varices (relative)', ['Measure nose to ear to xiphisternum', 'Lubricate; pass along the floor of the nose, ask the patient to swallow', 'Confirm position by aspirate pH ≤ 5.5 or chest X-ray before any feed', 'Secure and document the length at the nostril'], 'Misplacement in the lung (fatal if fed), epistaxis, aspiration'),
  P('Chest drain insertion', /chest drain|thoracostomy|pneumothorax drain|intercostal drain/i, 'Pneumothorax (large or under tension after decompression), haemothorax, empyema, large effusions', 'Coagulopathy (relative), loculated collections without imaging', ['Triangle of safety: lateral border of pectoralis major, anterior border of latissimus dorsi, 5th intercostal space, apex below the axilla', 'Ultrasound guidance for fluid; aseptic technique, local anaesthetic', 'Insert above the rib below (the neurovascular bundle runs under each rib)', 'Connect to an underwater seal; confirm swinging and bubbling; X-ray'], 'Bleeding, organ injury, infection, re-expansion pulmonary oedema, malposition'),
  P('Venepuncture', /venepuncture|venipuncture|blood draw|phlebotom/i, 'Blood tests', 'Infection or injury at the site, arm with a fistula', ['Identify the patient and label at the bedside', 'Tourniquet, antecubital fossa vein, clean and dry', 'Needle bevel up at 15–30°, fill tubes in order of draw (cultures, citrate, serum, heparin, EDTA, fluoride)', 'Release tourniquet before removing the needle; pressure'], 'Haematoma, fainting, nerve injury, arterial puncture'),
  P('Appendicectomy', /appendic(ectomy|itis surgery)|appendectomy/i, 'Acute appendicitis', 'Appendix mass (often treated conservatively first)', ['General anaesthesia, usually laparoscopic (three ports)', 'Identify the appendix at the base of the caecum where the taeniae converge', 'Divide the mesoappendix, ligate or staple the base, remove in a bag', 'Wash out if perforated'], 'Wound infection, intra-abdominal abscess, bleeding, stump leak, ileus'),
  P('Caesarean section', /caesarean|cesarean|c-section/i, 'Obstructed labour, fetal distress, malpresentation, previous classical scar, placenta praevia', 'Relative: maternal instability (stabilise first)', ['Spinal anaesthesia usually; antibiotics before incision; thromboprophylaxis', 'Pfannenstiel incision; lower uterine segment transverse incision', 'Deliver baby and placenta; oxytocin', 'Close uterus in two layers, then the abdomen'], 'Haemorrhage, infection, VTE, bladder or bowel injury, scar complications in future pregnancies'),
  P('Cardiopulmonary resuscitation', /\bcpr|resuscitation|cardiac arrest/i, 'Unresponsive and not breathing normally', 'Valid DNACPR decision', ['Call for help and an AED; 30:2 at 100–120/min, 5–6 cm deep', 'AED: shock if advised, resume compressions immediately', 'Advanced: adrenaline 1 mg every 3–5 min (immediately in non-shockable rhythms), amiodarone 300 mg after the third shock; treat reversible causes (4 Hs and 4 Ts)'], 'Rib fractures, hypoxic brain injury'),
  P('Blood transfusion', /transfus|blood product|packed cells/i, 'Symptomatic anaemia or Hb below threshold (often 70 g/L; 80 with heart disease), haemorrhage', 'Patient refusal (e.g. some Jehovah’s Witnesses: discuss alternatives)', ['Group and crossmatch; consent', 'Bedside check: patient ID against the unit, blood group, expiry', 'Observations before, at 15 minutes and after', 'One unit over 1.5–3 hours (faster in haemorrhage)'], 'Febrile reaction, allergic reaction, haemolytic reaction (ABO incompatibility: stop immediately), fluid overload (TACO), TRALI'),
];

/* ---------------- calculators ---------------- */

const r1 = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
export function medCalc(name, p = {}) {
  const n = (k) => Number(p[k]);
  switch (String(name).toLowerCase()) {
    case 'bmi': { const kg = n('weight_kg'), m = n('height_cm') / 100; if (!(kg > 0 && m > 0)) throw new Error('Give weight_kg and height_cm.'); const b = kg / (m * m); return { bmi: r1(b), band: b < 18.5 ? 'underweight' : b < 25 ? 'healthy' : b < 30 ? 'overweight' : b < 35 ? 'obese class I' : b < 40 ? 'obese class II' : 'obese class III', note: 'Asian and Black populations face higher risk at lower BMI (action from 23 or 27.5 in some guidance).' }; }
    case 'bsa': { const kg = n('weight_kg'), cm = n('height_cm'); if (!(kg > 0 && cm > 0)) throw new Error('Give weight_kg and height_cm.'); return { bsa_m2: r1(Math.sqrt((kg * cm) / 3600), 2), formula: 'Mosteller: √(height cm × weight kg / 3600)' }; }
    case 'crcl': case 'creatinine_clearance': {
      const age = n('age'), kg = n('weight_kg'), female = /^f/i.test(String(p.sex || '')); let cr = n('creatinine_umol');
      if (!cr && n('creatinine_mgdl')) cr = n('creatinine_mgdl') * 88.4;
      if (!(age > 0 && kg > 0 && cr > 0)) throw new Error('Give age, weight_kg, sex and creatinine_umol (or creatinine_mgdl).');
      const v = ((140 - age) * kg * (female ? 1.04 : 1.23)) / cr;
      return { crcl_ml_min: r1(v), formula: 'Cockcroft–Gault (SI): (140 − age) × weight × 1.23 (men) or 1.04 (women) ÷ creatinine µmol/L', note: 'Use actual body weight unless obese; drug datasheets often specify CrCl rather than eGFR.' };
    }
    case 'map': { const s = n('systolic'), d = n('diastolic'); if (!(s > 0 && d > 0)) throw new Error('Give systolic and diastolic.'); const m = d + (s - d) / 3; return { map_mmHg: r1(m, 0), note: m < 65 ? 'Below 65: organ perfusion at risk.' : 'A MAP of 65 or more is the usual target in shock.' }; }
    case 'corrected_calcium': { const ca = n('calcium'), alb = n('albumin'); if (!(ca > 0 && alb > 0)) throw new Error('Give calcium (mmol/L) and albumin (g/L).'); return { corrected_mmol_l: r1(ca + 0.02 * (40 - alb), 2), formula: 'Ca + 0.02 × (40 − albumin)' }; }
    case 'anion_gap': { const na = n('sodium'), cl = n('chloride'), hco3 = n('bicarbonate'), k = n('potassium') || 0; if (!(na > 0 && cl > 0 && hco3 > 0)) throw new Error('Give sodium, chloride, bicarbonate.'); const g = na + k - cl - hco3; return { anion_gap: r1(g), note: `${k ? 'With potassium: normal about 10–20.' : 'Normal about 8–16.'} A high-gap acidosis suggests lactate, ketones, renal failure or toxins (MUDPILES).` }; }
    case 'qtc': { const qt = n('qt_ms'), hr = n('heart_rate'); if (!(qt > 0 && hr > 0)) throw new Error('Give qt_ms and heart_rate.'); const rr = 60 / hr; const b = qt / Math.sqrt(rr), f = qt / Math.cbrt(rr); return { bazett_ms: Math.round(b), fridericia_ms: Math.round(f), note: 'Prolonged: > 450 ms (men), > 470 ms (women); > 500 ms is high risk. Fridericia is better at fast or slow rates.' }; }
    case 'paeds_weight': { const age = n('age_years'); if (!(age >= 1 && age <= 10)) throw new Error('Give age_years between 1 and 10.'); return { estimated_kg: (age + 4) * 2, formula: 'APLS: (age + 4) × 2', note: 'An estimate: weigh the child when you can.' }; }
    case 'maintenance_fluids': { const kg = n('weight_kg'); if (!(kg > 0)) throw new Error('Give weight_kg.'); const day = kg <= 10 ? kg * 100 : kg <= 20 ? 1000 + (kg - 10) * 50 : 1500 + (kg - 20) * 20; return { ml_per_day: Math.round(day), ml_per_hour: r1(day / 24), formula: 'Holliday–Segar 100/50/20 ml/kg/day', note: 'Adults: about 25–30 ml/kg/day. Reduce in heart or kidney failure; children with acute illness often get less.' }; }
    case 'gcs': { const e = n('eye'), v = n('verbal'), m = n('motor'); if (!(e >= 1 && e <= 4 && v >= 1 && v <= 5 && m >= 1 && m <= 6)) throw new Error('Give eye 1–4, verbal 1–5, motor 1–6.'); const t = e + v + m; return { gcs: t, band: t <= 8 ? 'severe (consider airway protection)' : t <= 12 ? 'moderate' : 'mild' }; }
    case 'curb65': { const pts = ['confusion', 'urea_over_7', 'rr_30_or_more', 'low_bp', 'age_65_or_more'].filter(k => p[k] === true || p[k] === 'true' || p[k] === 1).length; return { curb65: pts, advice: pts <= 1 ? 'Low risk: home treatment may be appropriate.' : pts === 2 ? 'Moderate: consider hospital treatment.' : 'High: hospital, consider critical care at 4–5.' }; }
    case 'chads2vasc': case 'cha2ds2vasc': {
      const age = n('age'); let s = 0;
      if (p.chf) s++; if (p.hypertension) s++; if (age >= 75) s += 2; else if (age >= 65) s++; if (p.diabetes) s++; if (p.stroke) s += 2; if (p.vascular) s++; if (/^f/i.test(String(p.sex || ''))) s++;
      return { score: s, advice: s === 0 || (s === 1 && /^f/i.test(String(p.sex || ''))) ? 'Low risk: anticoagulation usually not needed.' : s === 1 ? 'Consider anticoagulation (men).' : 'Anticoagulation recommended (balance bleeding risk with ORBIT or HAS-BLED).' };
    }
    case 'wells_pe': {
      const items = { dvt_signs: 3, pe_most_likely: 3, hr_over_100: 1.5, immobilisation_or_surgery: 1.5, previous_vte: 1.5, haemoptysis: 1, cancer: 1 };
      const s = Object.entries(items).reduce((a, [k, v]) => a + (p[k] ? v : 0), 0);
      return { score: s, advice: s > 4 ? 'PE likely: CTPA (anticoagulate while waiting if delayed).' : 'PE unlikely: D-dimer; if positive, CTPA.' };
    }
    case 'alcohol_units': { const ml = n('volume_ml'), abv = n('abv_percent'); if (!(ml > 0 && abv > 0)) throw new Error('Give volume_ml and abv_percent.'); return { uk_units: r1(ml * abv / 1000), grams_alcohol: r1(ml * abv / 100 * 0.789), note: 'UK low-risk guidance: no more than 14 units a week, spread over several days.' }; }
    case 'dose_by_weight': { const kg = n('weight_kg'), mgkg = n('mg_per_kg'), max = n('max_mg'); if (!(kg > 0 && mgkg > 0)) throw new Error('Give weight_kg and mg_per_kg.'); const d = kg * mgkg; return { dose_mg: r1(max && d > max ? max : d, 2), capped: !!(max && d > max), note: 'Always confirm against a formulary (BNF, BNFc, WHO) for the drug, indication and kidney function.' }; }
    default: throw new Error('Unknown calculator. Use bmi, bsa, crcl, map, corrected_calcium, anion_gap, qtc, paeds_weight, maintenance_fluids, gcs, curb65, cha2ds2vasc, wells_pe, alcohol_units, dose_by_weight.');
  }
}

/* ---------------- lookups ---------------- */

const lc = (s) => String(s || '').toLowerCase().trim();
export function findDrug(q) {
  const k = lc(q);
  if (!k) return null;
  return DRUGS.find(d => lc(d.name) === k || d.aliases.some(a => lc(a) === k))
    || DRUGS.find(d => lc(d.name).includes(k) || k.includes(lc(d.name)) || d.aliases.some(a => k.includes(lc(a))) || lc(d.cls).includes(k))
    || nearest(k);
}
// Misspellings ("amoxicilin", "paracetamole"): the closest name within a couple of edits.
function edits(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function nearest(k) {
  if (k.length < 5) return null;
  let best = null, bestD = k.length >= 8 ? 3 : 2;
  for (const d of DRUGS) for (const name of [d.name, ...d.aliases]) {
    const e = edits(k, lc(name));
    if (e < bestD) { best = d; bestD = e; }
  }
  return best;
}
const tagsOf = (q) => {
  const k = lc(q);
  const d = findDrug(k);
  const tags = new Set([k]);
  if (d) { tags.add(lc(d.name)); d.aliases.forEach(a => tags.add(lc(a))); lc(d.cls).split(/[\s/(),-]+/).forEach(t => t.length > 2 && tags.add(t)); if (/nsaid/i.test(d.cls)) tags.add('nsaid'); if (/opioid/i.test(d.cls)) tags.add('opioid'); if (/ssri/i.test(d.cls)) tags.add('ssri'); if (/statin/i.test(d.cls)) tags.add('statin'); if (/ace inhibitor/i.test(d.cls)) tags.add('ace inhibitor'); if (/receptor blocker/i.test(d.cls)) tags.add('arb'); if (/beta-blocker/i.test(d.cls)) tags.add('beta blocker'); if (/nitrate/i.test(d.cls)) tags.add('nitrate'); if (/pde5/i.test(d.cls)) tags.add('pde5'); if (/sulfonylurea/i.test(d.cls)) tags.add('sulfonylurea'); if (/direct oral/i.test(d.cls)) tags.add('doac'); if (/diuretic/i.test(d.cls)) tags.add('diuretic'); if (/thiazide/i.test(d.cls)) tags.add('thiazide'); }
  return tags;
};
const hits = (tags, list) => list.some(x => [...tags].some(t => t === x || t.includes(x) && x.length > 3));

/** High-risk interactions among a list of drugs. */
export function checkInteractions(drugs = []) {
  const list = (Array.isArray(drugs) ? drugs : String(drugs).split(/[,;+]| and /i)).map(s => s.trim()).filter(Boolean);
  const found = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = tagsOf(list[i]), b = tagsOf(list[j]);
    for (const [x, y, effect] of PAIRS) {
      if ((hits(a, x) && hits(b, y)) || (hits(a, y) && hits(b, x))) { found.push({ drugs: [list[i], list[j]], effect }); break; }
    }
  }
  return { checked: list, interactions: found, note: found.length ? 'These are the well-known high-risk pairs; a full interaction checker (BNF, Lexicomp, Medscape) may list more.' : 'None of the well-known high-risk pairs. That does not prove the combination is safe: check a full interaction reference and the patient’s kidney and liver function.' };
}

/** Entry point for the medical_reference tool. */
export async function medicalReference({ mode = 'topic', query = '', drugs = [], calc = '', params = {} } = {}) {
  const q = String(query || '');
  const safety = 'Educational and decision-support information, not a diagnosis or prescription. Doses and ranges vary by country, lab and patient; urgent symptoms need emergency care (112 in Nigeria).';
  if (mode === 'calc' || calc) {
    try { return { status: 'success', mode: 'calc', calculator: calc || q, result: medCalc(calc || q, params || {}), safety }; }
    catch (e) { return { status: 'error', mode: 'calc', message: e.message }; }
  }
  if (mode === 'interactions') return { status: 'success', mode, ...checkInteractions(drugs.length ? drugs : q), safety };
  if (mode === 'drug') {
    const d = findDrug(q);
    if (!d) return { status: 'success', mode, found: false, message: `“${q}” is not in the built-in drug notes. Use lookup_compound for its chemistry, or browse_web for a formulary entry (BNF, WHO, Medscape) and cite it.`, safety };
    return { status: 'success', mode, ...(lc(d.name) !== lc(q) && !d.aliases.some(a => lc(a) === lc(q)) && !lc(d.name).includes(lc(q)) ? { matched: d.name } : {}), drug: { name: d.name, class: d.cls, mechanism: d.mech, uses: d.uses, adverseEffects: d.ae, contraindicationsAndCautions: d.ci, monitoring: d.monitor || undefined, alsoCovers: d.aliases.length ? d.aliases : undefined }, safety };
  }
  if (mode === 'lab' || mode === 'labs') {
    const k = lc(q).replace(/[\s-]+/g, '_');
    const all = Object.entries(LABS);
    const pick = all.filter(([id, l]) => id.includes(k) || lc(l.name).includes(lc(q)) || (k && k.split('_').some(w => w.length > 2 && (id.includes(w) || lc(l.name).includes(w)))));
    return { status: 'success', mode: 'lab', results: (pick.length ? pick : all).slice(0, pick.length ? 6 : 30).map(([, l]) => l), note: 'Adult ranges; each laboratory publishes its own. Interpret with the clinical picture and trends.', safety };
  }
  if (mode === 'vitals') return { status: 'success', mode, vitals: VITALS, safety };
  if (mode === 'procedure') {
    const p = PROCEDURES.filter(x => x.match.test(q) || lc(x.name).includes(lc(q)));
    return { status: 'success', mode, procedures: (p.length ? p : PROCEDURES).slice(0, p.length ? 3 : 20).map(({ match, ...rest }) => (p.length ? rest : { name: rest.name })), message: p.length ? 'Explain the steps in order and the main risks; procedures are learned under supervision.' : 'Not in the built-in list: these are. Research others with browse_web and cite the source.', safety };
  }
  const topics = MED_TOPICS.filter(t => t.match.test(q));
  return {
    status: 'success', mode: 'topic',
    topics: (topics.length ? topics : MED_TOPICS.slice(0, 2)).slice(0, 4).map(({ id, title, points, red }) => ({ id, title, points, redFlags: red.length ? red : undefined })),
    message: 'Apply these notes to the person’s question. Lead with any red flag that needs urgent care. For anatomy use anatomy_lookup; for a compound’s chemistry lookup_compound; for disease details search_diseases; for current guidelines browse_web and cite the source.',
    safety,
  };
}
