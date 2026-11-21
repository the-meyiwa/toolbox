/* ============================================================
   TOOLBOX — Kinds of thing

   What a thing in Mind IS: not five templates but a few hundred real
   kinds, grouped by part of life, each with the words people use for
   it and the properties worth keeping. "Song" and "Music artist" and
   "Visual artist" are different things; so are "Dish" and "Recipe",
   "Book" and "Author", "Medication" and "Allergy".

   Anything not here is still fine: type it, and Mind keeps it as your
   own kind and asks what you want to remember about it
   (see `defineKind` in mind-store.js).

   The same catalogue is what the Assistant files by: it maps what you
   tell it to a kind, and each kind says which part of life (room) it
   belongs to. Pure; no storage, no DOM.

   Line format:   Kind ~ synonym, synonym : property, property
   ============================================================ */

const CATALOG = `
# People | 214 | person | People
Person ~ human, individual : relationship, birthday, phone, email, where we met
Family member ~ relative, sibling, parent, cousin, aunt, uncle, in-law : relationship, birthday, lives in, phone
Friend ~ buddy, mate, bestie : since, birthday, lives in, shared interests
Partner ~ spouse, husband, wife, girlfriend, boyfriend, fiance : since, birthday, anniversary, likes
Child ~ son, daughter, kid, baby : birthday, school, allergies, interests
Colleague ~ coworker, teammate, workmate : company, role, team, email
Boss ~ manager, supervisor, line manager : company, role, email
Client ~ customer, account : company, project, email, phone, value
Mentor ~ coach, advisor, guide, teacher : field, since, how we met
Teacher ~ lecturer, professor, tutor, instructor : subject, school, email
Student ~ pupil, learner : school, level, subjects
Neighbour ~ neighbor : address, since, phone
Contact ~ acquaintance, connection, lead : company, role, phone, email, met at
Public figure ~ celebrity, politician, influencer, personality : known for, country, born
Historical figure ~ historian, ancestor, leader : era, known for, born, died
Fictional character ~ character, protagonist, villain : appears in, creator, traits
Role model ~ hero, inspiration, idol : why, field
Doctor ~ physician, gp, surgeon, dentist, therapist : speciality, clinic, phone
Lawyer ~ attorney, solicitor, counsel : firm, speciality, phone
Artist ~ creator, performer : medium, known for
Author ~ writer, novelist, poet, journalist : genres, known for, country
Athlete ~ player, footballer, runner, boxer, sportsman : sport, team, country
Scientist ~ researcher, inventor, engineer : field, known for
Entrepreneur ~ founder, ceo, businessperson : company, industry
Developer ~ programmer, engineer, coder : languages, company, github

# Music | 330 | song | Music
Song ~ track, tune, single, music, jam, hit : artist, composer, album, year, genre, mood
Album ~ record, lp, ep, mixtape, soundtrack : artist, year, genre, label, tracks
Music artist ~ musician, singer, rapper, vocalist, songwriter, dj, producer : genre, origin, instruments, active from, best known for
Band ~ group, duo, trio, orchestra, choir, boy band : genre, members, formed, origin
Composer ~ classical composer, arranger : era, nationality, best known for, instrument
Playlist ~ mix, setlist, queue : mood, occasion, platform, link
Music genre ~ style, sound, scene : origin, defining artists, mood
Instrument ~ guitar, piano, drums, violin, saxophone, flute, keyboard : type, skill level, owned, brand
Concert ~ gig, show, festival, recital, tour : artist, venue, date, tickets
Music video ~ clip, visualiser : artist, director, year, link
Lyric ~ verse, chorus, bar : song, artist, meaning
Podcast ~ show, audio series, radio show : host, topic, platform, link
Radio station ~ fm, channel : frequency, genre, city, link
Music venue ~ club, hall, arena, theatre : city, capacity, address
Record label ~ label, imprint : founded, artists, country
Music theory ~ chord, scale, key, rhythm, harmony : topic, example, level

# Film & TV | 20 | media | Film & TV
Movie ~ film, flick, cinema, motion picture : director, year, genre, lead actors, rating, where to watch
TV show ~ series, tv series, sitcom, drama, programme, telenovela : creator, seasons, genre, network, status
Episode ~ chapter, season finale : show, season, number, plot
Documentary ~ docuseries, true story : topic, director, year, platform
Anime ~ manga adaptation, japanese animation : studio, episodes, genre, status
Cartoon ~ animation, animated series, kids show : studio, characters, year
Actor ~ actress, performer, cast member, star : known for, born, country
Director ~ filmmaker, showrunner : known for, genre, country
Film franchise ~ saga, cinematic universe, trilogy : films, studio, order to watch
Streaming service ~ netflix, showmax, hulu, prime video, platform : plan, price, renewal
YouTube channel ~ vlogger, creator channel : creator, topic, link, subscribers
Short film ~ clip, sketch, skit : creator, length, link
Media ~ video, audio, recording, clip : kind, source, link
Trailer ~ teaser, promo : movie, release date, link
Award ~ oscar, grammy, prize, trophy : winner, year, category

# Books & writing | 32 | note | Reading
Book ~ novel, ebook, audiobook, textbook, biography, memoir : author, genre, year, status, rating
Book series ~ saga, trilogy, collection : author, books, status
Poem ~ verse, poetry, haiku, sonnet : poet, theme, year
Article ~ blog post, essay, news story, paper, story, write-up : author, publication, date, link
Quote ~ saying, line, citation, motto, adage : said by, source, theme
Proverb ~ idiom, adage, old saying : language, meaning, origin
Magazine ~ journal, periodical, newsletter : publisher, topic, frequency
Newspaper ~ daily, paper : country, language, link
Comic ~ graphic novel, manga, webtoon : creator, publisher, status
Short story ~ tale, fable, folktale : author, theme, length
Research paper ~ journal article, thesis, study, publication : authors, year, field, doi, link
Manuscript ~ draft, script, screenplay, outline : title, status, word count, genre
Publisher ~ imprint, press : country, genres
Library ~ bookstore, archive : city, membership, hours
Reading list ~ to-read, bookshelf, wishlist : topic, count
Writing prompt ~ premise, plot idea : genre, status
Journal entry ~ diary, log, daybook, reflection : date, mood, topic

# Art & design | 292 | artist | Art & design
Visual artist ~ painter, illustrator, sculptor, photographer, designer, cartoonist : medium, style, known for, country
Artwork ~ painting, drawing, sculpture, mural, print, illustration : artist, year, medium, where seen
Photograph ~ photo, picture, shot, snapshot, image : date, place, subject, camera
Art movement ~ school, style, period : era, key artists, traits
Museum ~ gallery, exhibition space : city, favourite exhibits, hours
Exhibition ~ expo, art show : venue, dates, theme
Design ~ layout, mockup, ui, branding, poster, logo : tool, client, status, link
Font ~ typeface, typography : designer, style, use
Colour palette ~ colour scheme, color, swatch, theme colours, brand colours : hex values, mood, use
Architecture ~ building style, structure, landmark building : architect, style, city, year
Craft ~ diy, handmade, knitting, pottery, crochet, origami : materials, skill level, status
Fashion design ~ outfit idea, lookbook, sewing pattern : designer, season, materials
Moodboard ~ inspiration board, reference board : theme, project, link
Art supply ~ paint, brush, pencil, canvas, sketchbook : brand, colour, where to buy
Tattoo ~ ink, body art : design, artist, location, meaning

# Games | 280 | custom | Games
Video game ~ game, console game, pc game, mobile game, rpg, shooter : platform, genre, developer, status, hours played
Board game ~ card game, tabletop, puzzle, chess set : players, play time, complexity, owned
Game character ~ avatar, hero, class, build : game, role, abilities
Game developer ~ studio, game studio, publisher : games, country
Gaming console ~ playstation, xbox, switch, ps5, controller : model, owned, accessories
Esports team ~ clan, squad, guild : game, region, players
Game mod ~ plugin, add-on, map : game, author, link
Puzzle ~ riddle, sudoku, crossword, brain teaser, rubik : kind, difficulty, status, answer
Toy ~ lego, action figure, doll, collectible : brand, owned, value
Hobby ~ pastime, interest, passion : since, level, gear, where
Collection ~ collectibles, stamps, coins, cards, memorabilia : count, theme, value

# Sports & fitness | 152 | project | Sports & fitness
Sport ~ game, athletics, football, basketball, tennis, cricket, rugby : level, team, rules, follow
Sports team ~ club, franchise, national team, squad : sport, league, city, favourite players
Sports league ~ championship, premier league, nba, competition : sport, country, season
Match ~ fixture, game day, final, derby : teams, date, venue, result
Workout ~ training session, gym session, exercise routine, hiit : type, duration, date, intensity
Exercise ~ movement, lift, stretch, drill, squat : muscle group, equipment, sets, reps
Fitness goal ~ target weight, pr, milestone : target, deadline, progress
Race ~ marathon, 5k, triathlon, run, ride : distance, date, result, location
Gym ~ fitness centre, studio, pool, court : address, membership, hours, cost
Personal best ~ pb, pr, record : activity, value, date
Training plan ~ programme, split, regimen, schedule : goal, duration, days per week
Sports gear ~ boots, trainers, racket, kit, equipment : brand, size, bought
Coach ~ trainer, pt : sport, contact, rate
Outdoor activity ~ hiking, camping, cycling, swimming, climbing, fishing : place, season, gear
Martial art ~ karate, judo, taekwondo, boxing, bjj : belt, dojo, since

# Food & drink | 18 | custom | Food & drink
Dish ~ meal, food, entree, main course, snack, soup, stew, jollof, rice dish : cuisine, ingredients, taste, where to get it
Recipe ~ cooking method, how to cook, formula : serves, time, ingredients, steps, source
Restaurant ~ eatery, diner, bistro, buka, canteen, food spot, fast food : cuisine, city, price range, best dish, address
Cafe ~ coffee shop, tea house, bakery : city, signature drink, wifi, address
Cuisine ~ food culture, national dish, kitchen : country, staples, favourites
Ingredient ~ spice, herb, produce, vegetable, fruit, grain, sauce : kind, use, season, substitute
Drink ~ beverage, juice, soda, smoothie, tea, water : kind, brand, taste, sugar
Coffee ~ espresso, latte, cappuccino, brew, beans : roast, origin, method, shop
Wine ~ red wine, white wine, champagne, vintage : grape, region, year, price
Beer ~ lager, stout, ale, craft beer : brewery, style, abv
Cocktail ~ mocktail, mixed drink, spirit : ingredients, spirit, glass
Dessert ~ sweet, cake, ice cream, pastry, pudding, chocolate : flavour, bakery, occasion
Fruit ~ berry, mango, orange, apple : season, taste, nutrition
Vegetable ~ greens, tuber, leafy : season, use, nutrition
Food brand ~ snack brand, food company : products, favourite item
Diet ~ eating plan, keto, vegan, fasting, meal plan : rules, goal, since
Grocery item ~ shopping item, staple, pantry item : store, usual price, quantity
Kitchen tool ~ utensil, pot, blender, air fryer, knife : brand, bought, use
Food allergy ~ intolerance, sensitivity : trigger, reaction, severity
Street food ~ roadside food, suya, shawarma, bole, puff puff : where, price, vendor

# Places & travel | 6 | place | Places
Place ~ location, spot, area, site, hangout : kind, city, why it matters, address
City ~ town, metropolis, capital, village : country, population, been there, favourite spots
Country ~ nation, state, republic : continent, capital, language, visited
Neighbourhood ~ district, estate, suburb, quarter : city, vibe, landmarks
Home ~ house, apartment, flat, residence, lodge, hostel : address, since, landlord, rent
Workplace ~ office, site, campus, hq : company, address, commute
Landmark ~ monument, attraction, wonder, heritage site, tourist spot : city, built, why visit
Park ~ garden, reserve, forest, nature trail, zoo : city, features, best time
Beach ~ coast, island, resort, lagoon : city, vibe, best time
Mountain ~ hill, peak, volcano, range : height, country, climbed
River ~ lake, waterfall, sea, ocean : country, length, nearby
Hotel ~ guesthouse, airbnb, resort, accommodation, hostel : city, price, rating, booking
Shop ~ store, mall, market, supermarket, boutique, pharmacy : city, sells, address, hours
Venue ~ hall, event centre, stadium, club, theatre, church : city, capacity, address
School ~ university, college, academy, campus, institute : city, level, years, programme
Hospital ~ clinic, pharmacy, medical centre : city, speciality, phone
Airport ~ terminal, station, port, bus stop, park : city, code, airlines
Trip ~ vacation, holiday, journey, getaway, tour, road trip, pilgrimage : destination, dates, budget, companions
Destination ~ bucket list place, dream destination : country, why, best time, budget
Itinerary ~ travel plan, schedule, route plan : trip, days, stops
Route ~ road, path, directions, commute : from, to, distance, duration
Visa ~ passport, permit, travel document : country, expiry, type
Neighbourhood spot ~ hangout, lounge, joint : area, vibe, best for

# Work & business | 190 | project | Work
Project ~ initiative, build, assignment, campaign, side project : status, goal, deadline, owner, link
Task ~ to-do, todo, action item, chore, errand : due, priority, status, project
Goal ~ objective, target, resolution, aim, ambition, okr : deadline, progress, why, metric
Milestone ~ checkpoint, achievement, deliverable : project, date, status
Company ~ business, startup, firm, employer, brand, enterprise : industry, role, founded, website, size
Job ~ position, career, occupation, profession, gig, internship : company, title, since, salary, status
Career path ~ profession, ladder, trajectory : field, next step, skills needed
Skill ~ ability, expertise, competency, talent, strength : level, since, evidence, learning plan
Meeting ~ standup, call, interview, appointment, catch-up : date, with, agenda, outcome
Product ~ offering, item for sale, service offering, feature : price, status, owner, customers
Competitor ~ rival, alternative : company, strengths, weaknesses
Customer segment ~ audience, persona, market : size, needs, channel
Business idea ~ venture, side hustle, startup idea, invention : market, status, first step, cost
Contract ~ agreement, nda, lease, mou, terms : parties, start, end, value, status
Invoice ~ bill sent, receipt, quote, estimate, proposal : client, amount, due, status
Process ~ workflow, procedure, sop, playbook, checklist, routine at work : steps, owner, tool
Decision ~ choice, verdict, ruling, call, resolution : date, options, reason, outcome
Risk ~ concern, threat, blocker, issue : likelihood, impact, mitigation
Resume ~ cv, portfolio, bio, profile : version, updated, target role
Certification ~ licence, license, qualification, badge, credential : issuer, date, expiry
Network event ~ conference, summit, meetup, workshop, webinar, expo : date, location, topic, contacts met
Team ~ department, squad, unit, committee : lead, members, purpose
Brand ~ label, make, trademark : owner, products, values
Business metric ~ kpi, revenue, churn, conversion, margin : value, target, period

# Learning | 240 | idea | Learning
Course ~ class, module, bootcamp, lecture series, mooc, training, lesson plan : provider, subject, progress, deadline, link
Subject ~ discipline, major, field of study, topic area : level, teacher, resources
Topic ~ theme, area, domain, interest area, field : why it matters, resources, status
Concept ~ principle, theory, idea in a field, definition, law : field, definition, example
Lesson ~ lecture, note from class, tutorial, session : course, date, key points
Exam ~ test, quiz, assessment, assignment, midterm, finals : subject, date, weight, result
Study plan ~ revision timetable, curriculum, syllabus, learning path : goal, duration, subjects
Flashcard ~ question and answer, memory card, term : front, back, deck
Formula ~ equation, identity, theorem, rule : field, statement, when to use
Learning resource ~ tutorial, website to learn, guide, cheat sheet, tool for studying : topic, link, format, cost
Degree ~ diploma, qualification earned, bsc, msc, phd : institution, field, year, grade
Scholarship ~ grant, bursary, fellowship : provider, amount, deadline, status
Research question ~ hypothesis, problem, thesis statement : field, status, notes
Language level ~ fluency, proficiency, cefr : language, level, goal
Skill to learn ~ learning goal, want to learn : why, first step, resource
Learning preference ~ how I learn best, learning style, study preference, how I like to be taught : mode, subject, evidence, strength, since
Study method ~ technique, way of revising, approach that worked, approach that failed : subject, worked well, didn't work, tried on
Learner insight ~ what I notice about you, learning pattern, how you think : evidence, strength, since, subject

# Tech | 188 | tech | Tech
Technology ~ tech, innovation, platform, stack : category, use, maturity
Programming language ~ language, js, python, rust, java, c++, typescript, go : paradigm, use, level, since
Framework ~ library, sdk, package, module, react, django : language, use, version
App ~ application, software, program, mobile app, saas, extension, plugin : platform, use, price, rating
Website ~ web page, site, blog, domain, url, portal, web app : url, purpose, owner, status
Tool ~ utility, instrument, gadget software, command line tool : use, platform, cost
Device ~ phone, laptop, tablet, smartwatch, camera, headphones, gadget, tv : brand, model, bought, price, specs
Operating system ~ os, windows, linux, android, ios, macos : version, devices
Cloud service ~ hosting, server, aws, azure, vercel, supabase : provider, plan, cost
Database ~ data store, sql, nosql, dataset, table : engine, size, schema
API ~ endpoint, webhook, integration, sdk, service interface : provider, auth, docs, limits
Algorithm ~ data structure, method, heuristic, routine, complexity : problem, complexity, language
Code snippet ~ script, function, regex, one-liner, command, query : language, purpose, code
Bug ~ defect, issue, error, glitch, ticket : project, severity, status, fix
Repository ~ repo, codebase, github project, git : url, language, status
AI model ~ llm, neural network, gpt, claude, gemini, model : provider, use, context size, cost
Account ~ login, profile, subscription account, handle on a service : service, username, plan, renewal
Network ~ wifi, router, vpn, isp, ip, domain setup : provider, speed, plan
Cybersecurity ~ security practice, 2fa, backup, password manager, privacy : tool, status
Hardware part ~ cpu, gpu, ram, ssd, motherboard, cable, component : brand, spec, bought
Smart home device ~ iot, smart bulb, sensor, camera, hub : brand, room, protocol
Keyboard shortcut ~ hotkey, command key, tip, trick : app, keys, action
Tech company ~ big tech, software company, laptop maker : products, founded, country

# Science & nature | 130 | custom | Science & nature
Animal ~ species, creature, wildlife, bird, fish, insect, mammal, reptile : habitat, diet, lifespan, interesting fact
Plant ~ tree, flower, herb, shrub, crop, houseplant, seed : kind, care, sun, water, where
Pet ~ dog, cat, puppy, kitten, rabbit, fish pet, parrot : species, breed, age, vet, birthday
Breed ~ dog breed, cat breed, cattle breed : species, traits, size, lifespan
Chemical element ~ element, metal, noble gas : symbol, atomic number, group, uses
Chemical compound ~ molecule, substance, chemical, drug compound, acid, salt : formula, uses, hazards
Planet ~ moon, star, galaxy, comet, constellation, asteroid, exoplanet : type, distance, facts
Space mission ~ rocket, satellite, probe, launch, telescope : agency, date, goal
Natural phenomenon ~ eclipse, aurora, earthquake, storm, tide, volcano eruption : cause, when, where
Weather ~ climate, season, forecast, rainfall, harmattan : place, pattern, impact
Scientific theory ~ law of physics, hypothesis, model, principle in science : field, scientist, summary
Experiment ~ trial, lab work, demo, test run, study design : hypothesis, method, result
Discovery ~ finding, breakthrough, invention, innovation : who, year, impact
Mineral ~ rock, gem, crystal, ore, fossil : colour, hardness, found in
Ecosystem ~ biome, habitat, rainforest, savanna, coral reef : location, species, threats
Environmental issue ~ pollution, climate change, deforestation, waste : region, cause, action
Unit of measure ~ unit, metric, scale, constant : quantity, definition, conversion
Mathematical concept ~ theorem, proof, function, set, sequence : branch, statement
Dinosaur ~ prehistoric animal, fossil creature : period, size, diet
Garden ~ farm, allotment, orchard, backyard growing : location, crops, size, season

# Health | 350 | memory | Health
Health condition ~ illness, disease, diagnosis, disorder, injury, syndrome, symptom, chronic condition : since, severity, treatment, doctor, triggers
Medication ~ medicine, drug, prescription, pill, tablet, supplement, vitamin, dose : dose, schedule, for, prescriber, refill date
Allergy ~ allergic reaction, intolerance to, hypersensitivity : trigger, reaction, severity, since
Symptom log ~ pain, headache, fever, flare-up, side effect : date, severity, notes
Medical appointment ~ checkup, clinic visit, dentist visit, scan, lab test, vaccination : date, doctor, reason, follow-up
Medical result ~ lab result, blood pressure, glucose, weight reading, scan result, vital : date, value, range, source
Vaccination ~ immunisation, jab, booster, shot : vaccine, date, next due
Mental health ~ mood, anxiety, stress, therapy, mindfulness, burnout, wellbeing : practice, trigger, what helps
Sleep ~ rest, bedtime, nap, insomnia, sleep schedule : usual hours, quality, what helps
Habit ~ routine habit, daily practice, ritual, streak, discipline : frequency, since, cue, reward
Healthy practice ~ self-care, meditation, hydration, stretching, walking : how often, benefit
Body measurement ~ height, weight, blood group, shoe size, clothing size : value, date
Insurance ~ health plan, policy, cover, nhis, hmo : provider, number, renewal, covers
Health professional ~ nurse, pharmacist, nutritionist, physio, counsellor : speciality, clinic, phone
Emergency contact ~ next of kin, ice, guardian : name, relationship, phone
Dietary need ~ nutrition goal, calorie target, macro, restriction : target, reason

# Home & belongings | 50 | desk | Belongings
Car ~ vehicle, automobile, suv, sedan, motorbike, bike, truck, bus, tricycle : make, model, year, plate, colour, service due
Vehicle part ~ tyre, battery, engine part, spare, oil : vehicle, brand, installed, next change
Appliance ~ fridge, tv set, washing machine, generator, ac, fan, cooker : brand, model, bought, warranty
Furniture ~ chair, sofa, bed, table, wardrobe, desk at home, shelf : room, brand, bought, size
Room in a home ~ bedroom, kitchen, living room, bathroom, study room : home, size, purpose
Clothing ~ shirt, dress, trousers, native wear, jacket, outfit, uniform, shoe, sneakers, bag : brand, size, colour, occasion
Accessory ~ watch, jewellery, sunglasses, belt, hat, wallet, ring, necklace : brand, material, gifted by
Perfume ~ fragrance, cologne, scent, body spray : brand, notes, occasion
Skincare product ~ moisturiser, cleanser, sunscreen, serum, soap, lotion : brand, skin type, rating, repurchase
Makeup ~ lipstick, foundation, mascara, eyeliner, beauty product : brand, shade, rating
Hairstyle ~ haircut, braids, locs, wig, barber : style, stylist, frequency, cost
Possession ~ belonging, item, thing I own, gear, equipment : since, value, where it is
Gift ~ present, surprise, wish, wishlist item : for, occasion, price, status
Wishlist item ~ want, thing to buy, upcoming purchase : price, where, priority
Purchase ~ order, buy, receipt, shopping : item, store, price, date
Warranty ~ guarantee, service plan, return policy : item, expires, claim steps
Tool box item ~ hardware, drill, spanner, repair item, diy tool : use, location, owner
Repair ~ maintenance, fix, service, renovation : item, date, cost, who
Subscription box ~ delivery, membership perk, club : provider, frequency, cost
Document ~ certificate, id card, passport copy, paper, form, file, letter : number kind, expiry, where kept
Key ~ lock, access code location, spare : what it opens, where kept

# Money | 100 | note | Money
Bank account ~ savings, current account, wallet, fintech account, card : bank, type, opened, nickname
Budget ~ spending plan, allowance, envelope : period, limit, categories
Expense ~ spending, cost, payment, bill paid, charge : amount, date, category, vendor
Income ~ salary, pay, earnings, revenue stream, allowance received : source, amount, frequency
Bill ~ utility, rent, tuition, electricity, internet bill, dues : amount, due date, payee, status
Subscription ~ membership, recurring payment, renewal, plan : service, price, renews, cancel link
Debt ~ loan, owing, credit, mortgage, iou, borrowed : lender, amount, rate, due
Investment ~ stock, shares, crypto, fund, bond, treasury bill, real estate : asset, amount, return, platform
Savings goal ~ fund, emergency fund, sinking fund, nest egg : target, saved, deadline
Financial advice ~ money rule, tip, principle : source, use
Tax ~ vat, paye, levy, filing, tin : type, due, amount, authority
Currency ~ forex, exchange rate, naira, dollar, rate : pair, rate, date
Price ~ cost of item, rate card, quote, tariff : item, amount, vendor, date
Asset ~ property owned, land, equipment value, holding : value, acquired, location
Insurance policy ~ cover, assurance, life policy, car insurance : provider, premium, renewal

# Time & events | 262 | memory | Events
Event ~ occasion, party, wedding, ceremony, gathering, celebration, reunion : date, place, who, notes
Birthday ~ bday, born day : person, date, gift ideas
Anniversary ~ milestone date, remembrance day : what, date
Holiday ~ festival day, public holiday, long weekend, vacation day, break : date, country, plans
Deadline ~ due date, cutoff, submission, closing date : what, date, status
Appointment ~ booking, reservation, slot, schedule item : with, date, place
Schedule ~ timetable, calendar block, rota, shift, agenda : days, hours, owner
Reminder ~ nudge, alert, to remember, don't forget : when, about
Memory ~ moment, recollection, experience, story from life, flashback, fact about me : when, where, who, feeling
Life event ~ graduation, move, new job, marriage, birth, loss : date, place, people, meaning
Achievement ~ win, award received, accomplishment, pr, proud moment : date, what, who helped
Lesson learned ~ takeaway, insight, mistake, wisdom, realisation : context, date, applies to
Dream ~ nightmare, vision, aspiration dream, night dream : date, theme
Tradition ~ custom, family ritual, annual practice, rite : origin, when, who
Season of life ~ chapter, phase, era of my life : from, to, theme
Timeline ~ history, chronology, sequence of events : topic, span

# Beliefs & culture | 310 | idea | Culture
Belief ~ conviction, faith, worldview, opinion : topic, strength, since
Value ~ principle, core value, standard, ethic, virtue : meaning, example, priority
Religion ~ faith tradition, denomination, church, mosque, spirituality, scripture : practice, holy days, community
Scripture ~ bible verse, quran verse, sacred text, hadith, prayer : source, reference, meaning
Philosophy ~ ism, school of thought, ethics, worldview theory : thinkers, ideas
Culture ~ ethnic group, heritage, society, customs, tribe, people group : region, language, traditions
Festival ~ carnival, cultural festival, parade, celebration annual : place, dates, significance
Folklore ~ myth, legend, tale, superstition : origin, moral
Politics ~ policy, election, party, government, law, bill, ideology : country, stance, date
Law ~ statute, regulation, right, act, case law, rule : jurisdiction, summary, source
Historical event ~ war, revolution, independence, treaty, movement, era : date, place, impact
Language custom ~ greeting, etiquette, manners, protocol, taboo : culture, usage
Social issue ~ cause, charity topic, advocacy, injustice, campaign : stance, org, action
Opinion ~ stance, view, take, hot take, debate position : topic, why, strength

# Ideas & notes | 42 | idea | Ideas
Idea ~ thought, concept for later, brainstorm, spark, inspiration, plan idea : area, status, next step
Note ~ memo, jotting, scribble, text, remark, summary : topic, source
Question ~ query, thing to find out, curiosity, puzzle to solve, unknown : topic, status, answer
Plan ~ strategy, roadmap, blueprint, proposal, approach, scheme : goal, steps, deadline
Principle ~ rule of thumb, heuristic, guideline, law of life, mantra : context, source
Pros and cons ~ comparison, trade-off, weighing, options : decision, options, verdict
List ~ checklist, collection of items, inventory, ranking, top ten : topic, count
Template ~ boilerplate, format, pattern, canned reply, starter : use, where
Reference ~ citation, source, bookmark, resource to keep, cheat sheet : topic, link
Link ~ url, bookmark link, web address, page to revisit : url, about, saved from
Snippet ~ clip, excerpt, extract, copy-paste text : source, use
Draft ~ rough version, work in progress, outline text : for, status
Theory ~ speculation, guess, conjecture, working theory : about, evidence
Challenge ~ problem, obstacle, puzzle in life, difficulty : area, status, ideas
Solution ~ fix, workaround, answer, resolution, hack : for, steps, tested
Experiment idea ~ try this, test later, trial to run : what, how, expected

# Online & social | 200 | link | Online
Social account ~ instagram, x, twitter, tiktok, facebook, linkedin, snapchat, handle : platform, username, followers, link
Online community ~ forum, subreddit, discord server, group chat, whatsapp group, telegram channel : platform, topic, link, role
Creator ~ content creator, streamer, blogger, vlogger, influencer online : platform, niche, link
Newsletter ~ mailing list, substack, digest, email list : author, topic, frequency
Blog ~ personal site, weblog, publication online : author, topic, link
Online store ~ ecommerce, marketplace, jumia, amazon, shop online : platform, categories, link
Email address ~ mailbox, inbox, alias : provider, use
Username ~ handle, nickname, gamertag, screen name : platform, notes
Hashtag ~ trend, tag, topic tag : platform, meaning
Meme ~ joke, viral post, gif, funny thing : source, context
Video ~ clip online, reel, tutorial video, livestream, stream : creator, platform, topic, link
Online course platform ~ udemy, coursera, khan academy, edx : plan, courses, cost
Chat group ~ group, channel, circle, squad chat : platform, members, purpose
Digital file ~ pdf, spreadsheet, slide deck, doc, download : format, location, about

# Languages | 170 | note | Languages
Language ~ tongue, dialect, mother tongue, yoruba, igbo, hausa, french, english, spanish, swahili : level, speakers, status, since
Word ~ term, vocabulary, jargon, slang, vocab entry : language, meaning, example
Phrase ~ expression, sentence, greeting, idiom phrase, saying in a language : language, meaning, when to use
Grammar rule ~ tense, conjugation, syntax, usage rule, grammar : language, rule, example
Pronunciation ~ accent, sound, tone, phonetics : word, language, tip
Translation ~ interpretation, equivalent, rendering : from, to, text
Alphabet ~ script, writing system, letters, characters : language, notes
Etymology ~ word origin, root, derivation : word, origin

# Organizations | 220 | person | Organizations
Organization ~ institution, association, body, agency, society, ngo, charity, foundation, union : sector, role, since, website
Club ~ society, fellowship, community group, chapter, association membership, alumni : meets, role, since
Government body ~ ministry, agency, council, parliament, department of state, regulator : country, function, contact
Religious community ~ church, parish, mosque, congregation, ministry, temple : city, leader, meets
Community ~ neighbourhood group, tribe community, circle, network of people : place, purpose, members
Political party ~ movement, coalition, faction : country, leader, ideology
Employer ~ former company, previous job place, organisation worked for : role, dates, reason left
Alumni group ~ old boys, class of, graduating set, former students : school, year, contact
Family ~ household, clan, lineage, family tree branch, extended family : surname, members, origin
Support group ~ helpline, self-help, peer circle, charity support : topic, schedule, contact

# Fashion & beauty | 320 | artist | Style
Style ~ aesthetic, look, fashion taste, vibe, dress code : keywords, inspiration, occasions
Fashion brand ~ designer label, clothing brand, sneaker brand, luxury house : country, favourite pieces, price range
Fabric ~ material, textile, ankara, lace, denim, cotton, silk : feel, use, where to buy
Tailor ~ seamstress, fashion designer person, cobbler, barber shop owner : contact, speciality, cost
Outfit ~ look of the day, ensemble, fit, combination : occasion, pieces, photo
Size ~ measurements, fit, dimensions of me, shoe size : item type, value
Colour ~ shade, hue, tone, favourite colour : hex, mood, use
Beauty routine ~ skincare routine, hair routine, grooming, regimen : steps, frequency, products

# Transport | 210 | place | Transport
Airline ~ carrier, flight company : hub, loyalty, experience
Flight ~ plane trip, booking flight, boarding pass, connecting flight : from, to, date, number, seat
Public transport ~ bus line, train line, metro, brt, ferry, danfo, taxi service : route, fare, stops
Road ~ highway, street, expressway, bridge, junction, traffic spot : city, conditions, notes
Driving licence ~ driver's license, permit to drive, vehicle papers : number kind, expiry, class
Traffic rule ~ road sign, road marking, highway code, driving rule, overtaking rule : meaning, when, penalty
Fuel ~ petrol, diesel, charging, gas station, mileage : price, station, consumption
Vehicle service ~ oil change, inspection, mot, tyre change, car repair : vehicle, date, cost, mechanic
Mechanic ~ garage, panel beater, vulcaniser, car dealer : speciality, contact, location
Ride-hailing ~ uber, bolt, indrive, taxi app : account, usual route, price

# Hobbies & crafts | 48 | custom | Hobbies
Knitting pattern ~ crochet pattern, stitch : yarn, difficulty, status
Painting project ~ canvas work, mural plan, sketch series : medium, subject, status
Photography spot ~ shoot location, golden hour spot : place, best time, subject
Camera ~ lens, dslr, mirrorless, gopro : brand, model, bought
Instrument practice ~ piece to learn, scale drill, etude : instrument, tempo, goal
Dance ~ choreography, dance style, afrobeat dance, salsa : style, teacher, level
Magic trick ~ illusion, card trick, sleight : method, props, level
Bird watching ~ birding, wildlife spotting : species seen, place, date
Fishing spot ~ angling place, pond, catch : place, species, season
Camping trip ~ hike, trek, bush trip, expedition : place, gear, dates
Cooking project ~ baking goal, meal prep plan, ferment : dish, schedule, status
Gardening task ~ planting, pruning, composting, watering plan : plant, season, status
Model kit ~ miniature, lego set, diorama, rc car : brand, pieces, status
Calligraphy ~ lettering, handwriting style, penmanship : script, pen, practice
Woodwork ~ carpentry, furniture build, joinery : project, wood, tools
Sewing project ~ alteration, tailoring job, costume : fabric, pattern, status
Stamp ~ coin, banknote, trading card, vinyl record : country, year, value
Karaoke song ~ sing-along, duet : song, key, partner
Trivia ~ fun fact, quiz question, did you know : topic, answer, source
Joke ~ pun, one-liner, funny story, riddle : setup, punchline, audience
Recipe idea ~ dish to try, cooking inspiration : cuisine, ingredients, source
Scavenger hunt ~ treasure hunt, challenge game : clues, prize

# Home & family life | 8 | person | Family life
Chore ~ housework, laundry, cleaning, dishes, errand at home : who, frequency, status
Family rule ~ house rule, curfew, agreement at home : applies to, reason
Household member ~ roommate, flatmate, housemate, lodger : since, room, contact
Meal plan ~ weekly menu, lunch box idea, dinner rota : week, dishes, shopping list
Shopping list ~ grocery run, market list, provisions : store, items, budget
Childcare ~ nanny, daycare, crèche, babysitter : provider, hours, cost
School run ~ pickup, drop-off, school transport : child, time, route
Family trip ~ reunion, village visit, holiday with family : where, who, dates
Home project ~ renovation, painting, plumbing job, decor plan : room, budget, status
Utility ~ water, electricity, gas, internet provider, nepa, dstv : provider, account, due
Landlord ~ tenant, estate agent, caretaker : property, phone, rent
Emergency plan ~ evacuation, first aid kit, safety plan : who, where, steps
Pregnancy ~ antenatal, due date, newborn : due, clinic, notes
Milestone of a child ~ first words, first steps, school start : child, date, notes
Family recipe ~ grandmother's dish, heritage meal : from, ingredients, occasion
Family history ~ ancestry, genealogy, roots, origin story : lineage, place, dates

# Weddings & celebrations | 340 | memory | Celebrations
Wedding ~ engagement, traditional wedding, white wedding, bridal shower : couple, date, venue, role
Party ~ get-together, birthday party, bash, housewarming, baby shower : host, date, place, theme
Guest ~ invitee, attendee, plus one, rsvp : event, status, diet
Vendor ~ caterer, decorator, mc, photographer hired, dj hired : service, quote, phone
Ceremony ~ naming ceremony, graduation ceremony, funeral, burial, award night : date, venue, dress code
Gift registry ~ gift list, wish registry, aso ebi : event, items, link
Toast ~ speech, best man speech, eulogy, tribute : event, draft, length
Dress code ~ attire, theme colours, aso ebi colour : event, details

# News & current affairs | 20 | link | News
News story ~ headline, breaking news, report, scoop : source, date, topic, link
News source ~ outlet, broadcaster, channel, journalist account : country, bias, link
Trend ~ viral topic, movement online, craze : platform, since, why
Election ~ vote, poll, ballot, campaign : country, date, candidates
Policy ~ government programme, subsidy, reform, budget item : country, effect, date
Conflict ~ war zone, tension, crisis, dispute : region, parties, status
Economic indicator ~ inflation, gdp, interest rate, unemployment : value, country, date
Court case ~ lawsuit, trial, ruling, judgment, petition : parties, court, status, date
Statistic ~ survey result, number, figure, data point, percentage : value, source, year
Fact check ~ claim, rumour, misinformation : claim, verdict, source

# Math & engineering | 188 | tech | Math & engineering
Equation ~ identity, expression, inequality : topic, solution, notes
Proof ~ derivation, lemma, corollary : theorem, method, status
Engineering project ~ circuit, prototype, cad design, build, machine : discipline, status, materials
Circuit ~ schematic, pcb, wiring, arduino, raspberry pi : components, purpose, status
Material ~ steel, concrete, alloy, polymer, wood type, composite : properties, uses, cost
Machine ~ motor, engine, pump, turbine, robot, drone, 3d printer : model, specs, use
Standard ~ spec, protocol, specification, rfc, iso, regulation code : body, number, summary
Unit conversion ~ conversion factor, ratio, constant : from, to, factor
Data set ~ csv, survey data, spreadsheet data, dataset download : source, rows, columns, license
Chart ~ graph, plot, dashboard, diagram, visualisation : data, tool, link
Statistical method ~ regression, t-test, anova, probability distribution : use, assumptions
Machine learning model ~ classifier, neural net, embedding, training run : task, accuracy, data
Software architecture ~ design pattern, microservice, schema design, system design : context, pros, cons
Design pattern ~ singleton, observer, factory, mvc : problem, solution, example
Command ~ terminal command, shell, git command, docker, cli : tool, flags, purpose
Environment ~ dev setup, config, env var, dockerfile, deployment : project, values, notes
Release ~ version, changelog, deploy, launch : project, date, notes
Test case ~ unit test, qa check, scenario : feature, steps, expected
Feature request ~ user story, requirement, enhancement : product, priority, status
Incident ~ outage, postmortem, downtime, security breach : date, cause, fix

# Health & body details | 12 | memory | Body
Exercise injury ~ sprain, strain, soreness, rehab : area, date, recovery
Dental ~ teeth, braces, cavity, dentist plan : treatment, date, dentist
Eye care ~ glasses, prescription, contact lenses, vision : strength, optician, date
Skin condition ~ eczema, acne, rash, dermatology : trigger, treatment, doctor
Pain ~ ache, migraine, back pain, cramp : area, frequency, what helps
Mood ~ feeling, emotion, energy level, stress level : date, level, cause
Water intake ~ hydration, fluid goal : target, habit
Nutrition ~ calories, macros, protein goal, vitamin intake, meal log : target, date, value
Fasting ~ intermittent fasting, ramadan fast, lent, detox : window, goal, since
Sleep schedule ~ wake time, bedtime goal, nap : times, quality
Cycle ~ period, ovulation, fertility tracking, menstrual cycle : start, length, symptoms
Therapy session ~ counselling, journaling prompt, cbt : date, topic, takeaway

# Shopping & services | 14 | place | Services
Service provider ~ plumber, electrician, tailor shop, laundry, barber, salon, courier : speciality, phone, rate, rating
Delivery ~ parcel, package, tracking, order shipped, courier delivery : item, carrier, tracking, eta
Return ~ refund, exchange, complaint, dispute : item, store, deadline, status
Coupon ~ discount code, voucher, promo, cashback, loyalty card : store, value, expires
Price comparison ~ best deal, alternative product, shopping research : item, options, winner
Receipt ~ proof of payment, transaction, bill of sale : store, amount, date
Marketplace listing ~ olx, jiji, craigslist ad, resale item, auction : item, price, link
Loyalty programme ~ rewards, points, miles, membership tier : provider, balance, expiry
Booking ~ ticket, reservation confirmation, seat, pass : what, date, reference
Rental ~ lease, hire, car rental, equipment hire, lodging booking : item, dates, cost, owner
Freelancer ~ contractor, consultant, agency, vendor online : skill, rate, platform, link
Appointment slot ~ queue number, clinic slot, embassy date : place, date, time
Pickup point ~ locker, drop-off, collection centre : address, hours
Complaint ~ feedback, review written, ticket raised : about, date, outcome

# Personal | 262 | memory | About me
Preference ~ like, dislike, favourite thing, taste, liking, fondness, pet peeve, interest : area, opinion, strength, why
Favourite ~ favorite, top pick, go-to, number one, best : category, why, since
Personality trait ~ character, temperament, strength, weakness, quirk : context, example
Fear ~ phobia, worry, anxiety trigger, dread : trigger, severity, coping
Aspiration ~ ambition, wish, vision, bucket list item, life goal, someday : why, first step, timeframe
Routine ~ daily schedule, morning routine, night routine, rhythm, ritual of the day : times, steps
Personal fact ~ about me, bio detail, trivia about me, profile detail, identity detail : value, since
Pet peeve ~ annoyance, irritant, turn-off, dealbreaker : context
Comfort ~ guilty pleasure, safe thing, treat, cosy thing, soothing : when, why
Motto ~ personal slogan, life rule, saying i live by, creed : source, meaning
Communication style ~ how i like answers, tone preference, format preference, how to talk to me : detail
Nickname ~ alias, pet name, other name : used by, origin
Achievement goal ~ target for the year, new year resolution, challenge to complete : deadline, progress
Memory aid ~ mnemonic, trick to remember, cue : for, how
Custom ~ other, misc, uncategorised, anything else : notes
Desk ~ desk : items
`;

/* ---------------- parsing ---------------- */

const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const singular = (s) => (s.length > 3 ? s.replace(/ies$/, 'y').replace(/(ss|us|is)$/, '$1').replace(/([^s])s$/, '$1') : s);

export const DOMAINS = [];
export const KINDS = [];
const BY_NAME = new Map();      // slug(name) → kind
const BY_WORD = new Map();      // slug(synonym) → kind[] (first wins)
const HIDDEN = new Set(['Desk', 'Custom']);

(function parse() {
  let domain = null;
  for (const raw of CATALOG.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const [name, hue, icon, room] = line.slice(1).split('|').map(s => s.trim());
      domain = { id: slug(name).replace(/ /g, '-'), name, hue: Number(hue), icon, room, kinds: [] };
      DOMAINS.push(domain);
      continue;
    }
    const [head, props = ''] = line.split(' : ');
    const [name, syn = ''] = head.split(' ~ ');
    const kind = {
      name: name.trim(), domain: domain.id, domainName: domain.name, hue: domain.hue, icon: domain.icon, room: domain.room,
      synonyms: syn.split(',').map(s => s.trim()).filter(Boolean),
      properties: props.split(',').map(s => s.trim()).filter(Boolean),
      hidden: HIDDEN.has(name.trim()),
    };
    KINDS.push(kind); domain.kinds.push(kind);
    BY_NAME.set(slug(kind.name), kind);
  }
  for (const k of KINDS) for (const w of k.synonyms) { const key = slug(w); if (key && !BY_NAME.has(key) && !BY_WORD.has(key)) BY_WORD.set(key, k); }
})();

/* ---------------- lookup ---------------- */

const GENERIC = { name: 'Custom', domain: 'personal', domainName: 'Personal', hue: 230, icon: 'custom', room: 'About me', synonyms: [], properties: [], hidden: true, custom: true };

/** The catalogue entry for a kind name or one of its synonyms ("singer" → Music artist), or null. */
export function resolveKind(text) {
  const key = slug(text);
  if (!key) return null;
  if (BY_NAME.has(key)) return BY_NAME.get(key);
  const one = singular(key);
  if (BY_NAME.has(one)) return BY_NAME.get(one);
  if (BY_WORD.has(key)) return BY_WORD.get(key);
  if (BY_WORD.has(one)) return BY_WORD.get(one);
  // "favourite song", "my music artist": only filler words in front, so "sneaker line" is not a quote
  const FILLER = new Set(['my', 'our', 'the', 'a', 'an', 'favourite', 'favorite', 'fav', 'best', 'top', 'current', 'new', 'old', 'all', 'time', 'dream', 'personal']);
  const words = key.split(' ');
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    if (!words.slice(0, words.length - n).every(w => FILLER.has(w))) continue;
    const tail = words.slice(-n).join(' ');
    for (const t of [tail, singular(tail)]) { if (BY_NAME.has(t)) return BY_NAME.get(t); if (BY_WORD.has(t)) return BY_WORD.get(t); }
  }
  return null;
}

/** The canonical name for what the person typed: the catalogue's spelling when it is one, else their own, tidied. */
export function canonicalKind(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!t) return '';
  const hit = resolveKind(t);
  if (hit && (slug(hit.name) === slug(t) || slug(hit.name) === singular(slug(t)) || hit.synonyms.some(s => slug(s) === slug(t) || slug(s) === singular(slug(t))))) return hit.name;
  return t[0].toUpperCase() + t.slice(1);
}

/** How a kind looks and what it carries: colour, icon, properties, the room it belongs to. Unknown kinds get the generic look. */
export function kindInfo(name, custom = []) {
  const hit = resolveKind(name);
  if (hit) return hit;
  const mine = custom.find(k => slug(k.name) === slug(name));
  return mine ? { ...GENERIC, name: mine.name, properties: mine.properties || [], custom: true, hidden: false, room: mine.room || GENERIC.room } : { ...GENERIC, name: String(name || 'Custom') };
}

export const isKnownKind = (text) => !!resolveKind(text);

/* ---------------- suggestions ---------------- */

const editDistance = (a, b) => {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
};

/**
 * Kinds to suggest for what has been typed. With nothing typed: the person's own kinds first, then
 * a spread across every part of life. Typed: names that start with it, then ones containing it, then
 * synonyms ("singer" finds Music artist), then near-misses ("musc" finds Music…).
 *   used     kind names already in the person's Mind (shown first, marked)
 *   custom   the person's own kinds [{ name, properties }]
 */
export function suggestKinds(query = '', { used = [], custom = [], limit = 40 } = {}) {
  const q = slug(query);
  const seen = new Set();
  const out = [];
  const add = (k, why = '') => {
    const key = slug(k.name);
    if (!k || seen.has(key) || k.hidden && !k.custom) return;
    seen.add(key); out.push({ ...k, why, mine: used.some(u => slug(u) === key) });
  };
  const own = custom.map(c => ({ ...kindInfo(c.name, custom), name: c.name, custom: true, hidden: false }));
  if (!q) {
    for (const u of used) { const k = resolveKind(u) || own.find(o => slug(o.name) === slug(u)); if (k) add(k.custom ? k : k, 'In your Mind'); else if (u) add({ ...GENERIC, name: u, hidden: false }, 'In your Mind'); }
    for (const k of own) add(k, 'Your kind');
    // a spread: the first few of every part of life
    for (let round = 0; round < 4 && out.length < limit; round++) for (const d of DOMAINS) { const k = d.kinds.filter(x => !x.hidden)[round]; if (k) add(k); }
    return out.slice(0, limit);
  }
  const pool = [...own, ...KINDS.filter(k => !k.hidden)];
  const rank = [];
  for (const k of pool) {
    const n = slug(k.name);
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 80 - Math.min(20, n.length - q.length);
    else if (n.split(' ').some(w => w.startsWith(q))) score = 65;
    else if (n.includes(q)) score = 50;
    else {
      const syn = k.synonyms.map(slug).find(s => s === q || s.startsWith(q) || s.split(' ').some(w => w.startsWith(q)));
      if (syn) score = syn === q ? 70 : 45;
      else if (k.synonyms.some(s => slug(s).includes(q))) score = 30;
      else if (q.length >= 4 && (editDistance(q, n) <= 1 || n.split(' ').some(w => w.length >= 4 && editDistance(q, w) <= 1) || k.synonyms.some(s => editDistance(q, slug(s)) <= 1))) score = 20;
      else if (k.properties.some(p => slug(p) === q)) score = 12;
    }
    if (score) rank.push({ k, score: score + (used.some(u => slug(u) === n) ? 8 : 0) + (k.custom ? 6 : 0) });
  }
  rank.sort((a, b) => b.score - a.score || a.k.name.localeCompare(b.k.name));
  for (const { k, score } of rank) add(k, score >= 100 ? 'Exact' : '');
  return out.slice(0, limit);
}

/** All kinds grouped by part of life, for browsing. */
export const kindsByDomain = () => DOMAINS.map(d => ({ ...d, kinds: d.kinds.filter(k => !k.hidden) }));

/* ---------------- property names ---------------- */

const KEY_GROUPS = [
  ['artist', 'singer', 'performer', 'musician', 'by', 'band', 'sung by', 'artiste'],
  ['composer', 'written by', 'composed by', 'songwriter'],
  ['author', 'writer', 'written by', 'novelist'],
  ['director', 'directed by', 'filmmaker'],
  ['year', 'release year', 'released', 'released in', 'date released', 'published'],
  ['genre', 'style', 'type of music', 'category'],
  ['album', 'record', 'lp'],
  ['location', 'place', 'where', 'city', 'based in', 'lives in'],
  ['rating', 'score', 'stars', 'my rating'],
  ['url', 'link', 'website', 'web address', 'site'],
  ['favorite', 'favourite', 'is favorite', 'is favourite', 'fav'],
  ['status', 'state', 'progress'],
  ['email', 'e-mail', 'mail'],
  ['phone', 'telephone', 'mobile', 'number', 'phone number'],
  ['birthday', 'birth date', 'date of birth', 'dob', 'born'],
  ['price', 'cost', 'amount'],
  ['brand', 'make', 'manufacturer'],
  ['company', 'employer', 'organisation', 'organization', 'works at'],
];
const KEY_CANON = new Map();
for (const g of KEY_GROUPS) for (const k of g) if (!KEY_CANON.has(slug(k))) KEY_CANON.set(slug(k), g[0]);

/** A group of equivalent property names → its first: "singer", "performer" and "by" are all "artist". */
export const canonicalKey = (key) => KEY_CANON.get(slug(key)) || slug(key).replace(/ /g, ' ');
