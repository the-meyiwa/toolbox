// Existing specialist routes supplement generic runHeadless, without mounting UI.
// These are hints for discovery, not permission grants or completion receipts.
export const SPECIALIST_ROUTES = {
  calculator:['evaluate_math_expression'], 'math-utility':['calculate_math'],
  'percentage-calculator':['evaluate_math_expression'], 'unit-converter':['unit_converter'],
  'vat-calculator':['business_calc'], 'margin-markup':['business_calc'], 'break-even':['business_calc'],
  'amortization-schedule':['business_calc'], 'compound-interest':['business_calc'], 'npv-irr':['business_calc'],
  'depreciation-calculator':['business_calc'], 'cap-table':['business_calc'], 'runway-calculator':['business_calc'],
  'unit-economics':['business_calc'], 'payroll-cost':['business_calc'], 'salary-converter':['business_calc'],
  'meeting-cost':['business_calc'], 'pto-accrual':['business_calc'], 'subscription-analyzer':['business_calc'],
  'image-compressor':['image_compress'], 'image-converter':['image_convert_and_resize'],
  'image-resizer':['image_convert_and_resize'], 'image-cropper':['image_crop'],
  'qr-generator':['generate_qr_code'], 'text-cleaner':['clean_text'],
  'pdf-merge':['pdf_process'], 'pdf-split':['pdf_process'], 'pdf-editor':['annotate_pdf'],
  'file-compressor':['compress_files'], 'file-decompressor':['extract_archive'],
  'music-theory-library':['music_library'], 'chord-finder':['music_theory'],
  'chemical-equation-balancer':['calculate_chemistry'], 'stoichiometry-calculator':['calculate_chemistry'],
  'periodic-table':['lookup_element'], 'compound-database':['lookup_compound'],
  'anatomy-explorer':['anatomy_lookup'], 'diseases-database':['search_diseases'],
  'tech-device-comparisons':['device_specs','device_compare'], 'chess':['chess_analyze','chess_play'],
  'container-planner':['design_container'], 'concrete-estimator':['estimate_construction'],
  'automobile-guide':['vehicle_part','vehicle_controls','vehicle_lookup'],
  notes:['execute_action'], calendar:['execute_action'], mind:['execute_action'],
};
