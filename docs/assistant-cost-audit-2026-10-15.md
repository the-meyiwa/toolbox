# Assistant execution audit — 2026-10-15

All 183 registered tools were imported and their explicit execution contracts inspected. 49 support headless execution; 46 additional interfaces have existing specialist/action routes. Remaining interfaces must be opened for interactive work; they are not falsely reported as executed.

## Implemented improvements

- Added DOM-free execution to case conversion, literal replacement, slug generation, line comparison, Base64, URL encoding, hashing and UUID generation. Reuses existing transformation functions; Unicode Base64 no longer overflows the argument stack on large input.
- Explicit single-operation prompts such as “base64 encode: …”, “format json: …” and “count words: …” run locally with zero provider calls. Existing arithmetic, units, percentages, VAT and clock answers remain local. Ambiguous prompts, files and multi-step requests retain normal planning.
- Discovery returns real executable modes/options and existing specialist routes in one call. Only requested matches are lazily imported, two at a time. It does not read UI workspaces.
- Removed hidden singleton rendering as an execution fallback: reading an unchanged artifact is not proof of conversion and could destroy an open tool's state.
- Local-first guidance covers calculators, structured extraction before OCR, metadata search before body reads, exact references, action batches, and public retrieval before Chromium (except explicit Use Browser).
- Known independent calculations may run concurrently; unknown tools and mutations remain ordering barriers.
- Ordinary image OCR prose does not trigger vision merely because it contains “then”. Explicit recognition and stronger flowchart node/arrow evidence retain vision routing.

## Route selection and limits

Text/developer work uses the shared local engines below. Business, maths, chemistry, music theory, reference databases and engineering have specialist tools; use their exact schemas rather than asking a model to approximate their output. Documents, CSV analysis, charts and Files use verified resource actions, selected sections and structured parsers. Image/PDF/archive/audio/video tools use their existing local processors where supported; embedded text precedes OCR. Browser, mail and Messages require network/service access; explicit browser selection still uses Chromium. Playground, Study, legal analysis and novel writing/reasoning may need a model. Timeline/3D/music editors, instruments, games, admin and publication interfaces retain interactive controls; only declared specialist operations are automated.

Headless describes an execution interface, not a promise of zero network access: some format engines load vendor modules or fonts, and OCR can download language packs. Specialist calls may fetch current data or invoke a model where their own contract requires it. These hints never bypass permissions, approvals, source-version checks, budget guards or verified saving. Local output generation itself uses no model credits; planning around it can still consume credits. No assumed percentage cost saving is claimed without production usage measurements.

## Complete inventory

| Tool | Category | Direct execution | Other existing Assistant route |
| --- | --- | --- | --- |
| word-counter | text | headless (analyze) | — |
| case-converter | text | headless (UPPER, lower, Title, Sentence, camelCase, snake_case, kebab-case) | — |
| find-replace | text | headless (literal) | — |
| slug-generator | text | headless (slug) | — |
| lorem-ipsum | text | interface | — |
| markdown-preview | text | interface | — |
| text-diff | text | headless (compare) | — |
| base64-codec | developer | headless (encode, decode) | — |
| url-codec | developer | headless (encode, component, decode) | — |
| html-entity-codec | developer | interface | — |
| jwt-decoder | developer | interface | — |
| korelearn | reference | interface | — |
| regex-tester | developer | interface | — |
| hash-generator | developer | headless (SHA-1, SHA-256, SHA-384, SHA-512) | — |
| uuid-generator | developer | headless (v4) | — |
| cron-parser | developer | interface | — |
| timestamp-converter | developer | interface | — |
| number-base-converter | developer | interface | — |
| code-playground | developer | interface | — |
| image-compressor | images-files | interface | image_compress |
| image-converter | images-files | interface | image_convert_and_resize |
| image-resizer | images-files | interface | image_convert_and_resize |
| image-cropper | images-files | interface | image_crop |
| image-metadata | images-files | interface | — |
| watermark-remover | images-files | interface | — |
| image-to-pdf | images-files | interface | — |
| pdf-merge | pdf | interface | pdf_process |
| pdf-split | pdf | interface | pdf_process |
| scribe | text | interface | — |
| ledger | numbers | interface | — |
| podium | business | interface | — |
| pdf-editor | pdf | interface | annotate_pdf |
| math-utility | numbers | interface | calculate_math |
| calculator | numbers | interface | evaluate_math_expression |
| percentage-calculator | numbers | interface | evaluate_math_expression |
| unit-converter | numbers | interface | unit_converter |
| random-number | numbers | interface | — |
| business-days | numbers | interface | — |
| color-converter | design | interface | — |
| color-palette-generator | design | interface | — |
| aspect-ratio | design | interface | — |
| qr-generator | design | interface | generate_qr_code |
| password-generator | security | interface | — |
| invoice-generator | business | interface | — |
| vat-calculator | business | interface | business_calc |
| margin-markup | business | interface | business_calc |
| break-even | business | interface | business_calc |
| amortization-schedule | business | interface | business_calc |
| compound-interest | business | interface | business_calc |
| npv-irr | business | interface | business_calc |
| depreciation-calculator | business | interface | business_calc |
| cap-table | business | interface | business_calc |
| runway-calculator | business | interface | business_calc |
| unit-economics | business | interface | business_calc |
| payroll-cost | business | interface | business_calc |
| salary-converter | business | interface | business_calc |
| meeting-cost | business | interface | business_calc |
| timesheet | business | interface | — |
| pto-accrual | business | interface | business_calc |
| subscription-analyzer | business | interface | business_calc |
| financial-analyzer | business | interface | — |
| email-signature | business | interface | — |
| currency-exchange | business | interface | — |
| net-subnet | networking | interface | — |
| ip-lookup | networking | interface | — |
| net-dns-lookup | networking | interface | — |
| net-whois | networking | interface | — |
| net-domain-availability | networking | interface | — |
| net-ssl-viewer | networking | interface | — |
| net-url-analyzer | networking | interface | — |
| net-sitemap | networking | interface | — |
| net-mac-lookup | networking | interface | — |
| anatomy-explorer | modeling | interface | anatomy_lookup |
| 3d-lab | modeling | interface | — |
| container-planner | modeling | interface | design_container |
| architecture-editor | modeling | interface | — |
| file-hash | security | interface | — |
| contrast-checker | design | interface | — |
| timer | everyday | interface | — |
| automations | everyday | interface | — |
| case-digest | law | interface | — |
| case-comparator | law | interface | — |
| legal-document-analyzer | law | interface | — |
| legal-research | law | interface | — |
| legal-pdf | law | interface | — |
| music | music | interface | — |
| automobile-guide | reference | interface | vehicle_part, vehicle_controls, vehicle_lookup |
| mail | business | interface | — |
| text-cleaner | text | interface | clean_text |
| algorithm-lab | developer | interface | — |
| uml-diagram | developer | interface | — |
| logic-lab | developer | interface | — |
| ohms-law | numbers | interface | — |
| resistor-code | numbers | interface | — |
| voltage-drop | numbers | interface | — |
| beam-calculator | numbers | interface | — |
| concrete-estimator | business | interface | estimate_construction |
| metronome | music | interface | — |
| tuner | music | interface | — |
| music-theory-library | music | interface | music_library |
| chord-finder | music | interface | music_theory |
| tempo-delay | music | interface | — |
| wiki | reference | interface | — |
| dictionary | reference | interface | — |
| bible | reference | interface | — |
| quran | reference | interface | — |
| flowchart | developer | interface | — |
| speed-test | networking | interface | — |
| weather-forecast | everyday | interface | — |
| interactive-map | everyday | interface | — |
| periodic-table | science | interface | lookup_element |
| chemical-equation-balancer | science | interface | calculate_chemistry |
| stoichiometry-calculator | science | interface | calculate_chemistry |
| compound-database | science | interface | lookup_compound |
| cosmetics-database | science | interface | — |
| file-compressor | images-files | interface | compress_files |
| file-decompressor | images-files | interface | extract_archive |
| audio-tag-editor | music | interface | — |
| video-player | everyday | interface | — |
| data-bot | business | interface | — |
| speaker-cleaner | everyday | interface | — |
| notes | text | interface | execute_action |
| books-library | text | interface | — |
| calendar | everyday | interface | execute_action |
| sound-effects | music | interface | — |
| file-drop | images-files | interface | — |
| diseases-database | everyday | interface | search_diseases |
| assistant | developer | interface | — |
| messaging | everyday | interface | — |
| browser | developer | interface | — |
| mind | everyday | interface | execute_action |
| tech-device-comparisons | everyday | interface | device_specs, device_compare |
| chess | everyday | interface | chess_analyze, chess_play |
| sudoku | everyday | interface | — |
| data-converter | developer | headless (convert, csv) | — |
| json-tools | developer | headless (format, minify, validate, compare, sort, types, flatten, string) | — |
| jsonpath-tester | developer | headless (run) | — |
| xml-tools | developer | headless (format, minify, validate, xpath, json) | — |
| sql-formatter | developer | headless (run) | — |
| gzip-codec | developer | headless (compress, decompress) | — |
| string-escaper | developer | headless (escape, unescape) | — |
| csv-tools | developer | headless (sort, filter, dedupe, columns, transpose, check, stats, delimiter) | — |
| list-tools | text | headless (sort, clean, shuffle, count, unique, group, rotate, wrap, number, sample) | — |
| text-transformer | text | headless (cipher, reverse, case, repeat, truncate, censor, palindrome) | — |
| text-extractor | text | headless (run) | — |
| hidden-characters | text | headless (find, clean, inspect) | — |
| morse-code | text | headless (run) | — |
| number-to-words | numbers | headless (run) | — |
| date-calculator | numbers | headless (between, add, day, duration, leap, discord) | — |
| cert-decoder | security | headless (run) | — |
| bcrypt-tool | security | headless (hash, verify) | — |
| color-blindness-simulator | design | interface | — |
| pdf-to-image | pdf | headless | — |
| pdf-ocr | pdf | headless | — |
| pdf-compare | pdf | headless | — |
| pdf-nup | pdf | headless | — |
| pdf-page-tools | pdf | headless | — |
| pdf-colour | pdf | headless | — |
| pdf-crop | pdf | headless | — |
| pdf-attachments | pdf | headless | — |
| pdf-tables | pdf | headless | — |
| pdf-protect | pdf | headless | — |
| pdf-repair | pdf | headless | — |
| pdf-workflow | pdf | headless | — |
| lossless-archiver | pdf | headless | — |
| video-compressor | media | headless | — |
| video-trimmer | media | headless | — |
| video-to-gif | media | headless | — |
| video-editor | media | headless | — |
| video-speed | media | headless | — |
| video-merger | media | headless | — |
| add-audio-to-video | media | headless | — |
| audio-converter | media | headless | — |
| audio-editor | media | headless | — |
| audio-merger | media | headless | — |
| beat-maker | music | interface | — |
| instruments | music | interface | — |
| composition-studio | music | interface | — |
| ear-training | music | interface | — |
| audio-analysis | music | interface | — |
| toolbox-admin | private | interface | — |
| study | private | interface | — |
| code-tutor | private | interface | — |
