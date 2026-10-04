#!/usr/bin/env python3
"""Builds js/lib/cosmetics/products-nigeria.js: what is on shelves in Nigeria.

Brands made in Nigeria and the international lines most sold there (markets,
supermarkets, pharmacies), each with its ingredient list.

Honesty rules for this file:
- Only brands and product lines that are sold in Nigeria. No invented brands.
- Every list is marked ref=typical unless it is a single-ingredient product: the
  key ingredients reflect the product's claims, the rest is the representative
  base formula for that kind of product, not a copy of one label. The app says
  so on the product page; the pack in hand is the final word.
- Variants are only the ones a line is sold in (scents, strengths, shades).

Run: python3 scripts/build-nigeria-cosmetics.py
"""

from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'js/lib/cosmetics/products-nigeria.js'

# ---------------------------------------------------------------- brands
# id | name | country | parent | founded | focus | tier
BRANDS = """
dudu-osun | Dudu-Osun | Nigeria | Tropical Naturals | | body,skincare | mass
joy-nigeria | Joy | Nigeria | PZ Cussons Nigeria | | body | mass
premier-ng | Premier | Nigeria | PZ Cussons Nigeria | | body | mass
imperial-leather | Imperial Leather | United Kingdom | PZ Cussons | 1938 | body | mass
carex | Carex | United Kingdom | PZ Cussons | 1985 | body | mass
cussons-baby | Cussons Baby | United Kingdom | PZ Cussons | | baby | mass
natures-gentle-touch | Nature's Gentle Touch | Nigeria | Megagrowth | | hair,body | mass
tura | Tura | Nigeria | | | body,skincare | mass
macleans | Macleans | United Kingdom | Haleon | 1927 | oral | mass
lifebuoy | Lifebuoy | United Kingdom | Unilever | 1894 | body | mass
dettol | Dettol | United Kingdom | Reckitt | 1932 | body | mass
magic-shave | Magic Shave | United States | SoftSheen-Carson | | men | mass
motions | Motions | United States | | | hair | mass
just-for-me | Just for Me | United States | | | hair | mass
profectiv | Profectiv | United States | | | hair | mass
clere | Clere | South Africa | Godrej | | body,hair | mass
armaf | Armaf | United Arab Emirates | Sterling Parfums | 2009 | fragrance | masstige
al-rehab | Al-Rehab | Saudi Arabia | Al-Rehab Perfumes | | fragrance | mass
swiss-arabian | Swiss Arabian | United Arab Emirates | | 1974 | fragrance | masstige
fogg | Fogg | India | Vini Cosmetics | 2011 | fragrance | mass
enchanteur | Enchanteur | Malaysia | Wipro Unza | | fragrance,body | mass
sure | Sure | United Kingdom | Unilever | | body | mass
dr-rashel | Dr. Rashel | China | | | skincare | mass
bioaqua | Bioaqua | China | | | skincare | mass
la-girl | L.A. Girl | United States | | | makeup | mass
sleek-makeup | Sleek MakeUP | United Kingdom | | 1990 | makeup | mass
oriflame | Oriflame | Sweden | | 1967 | skincare,makeup,fragrance,body | mass
ruby-rose | Ruby Rose | Brazil | | | makeup | mass
kiss-ny | Kiss | United States | | | makeup,nails | mass
"""

# ---------------------------------------------------------------- base formulas (typical)
SOAP = 'Sodium Palmate, Sodium Palm Kernelate, Aqua, Glycerin, Parfum, Sodium Chloride, Titanium Dioxide, Tetrasodium EDTA, Tetrasodium Etidronate'
BLACK_SOAP = 'Aqua, Potassium Palm Kernelate, Butyrospermum Parkii Butter, Mel, Citrus Aurantifolia Juice, Aloe Barbadensis Leaf Juice, Pterocarpus Osun Bark Powder, Theobroma Cacao Pod Ash, Glycerin, Parfum'
LOTION = 'Aqua, Glycerin, Paraffinum Liquidum, Stearic Acid, Isopropyl Myristate, Glyceryl Stearate, Cetyl Alcohol, Dimethicone, Triethanolamine, Carbomer, Parfum, Methylparaben, Propylparaben, Disodium EDTA'
CREAM = 'Aqua, Paraffinum Liquidum, Petrolatum, Glycerin, Cetearyl Alcohol, Stearic Acid, Glyceryl Stearate, Isopropyl Palmitate, Dimethicone, Parfum, Phenoxyethanol, Methylparaben, Disodium EDTA'
JELLY = 'Petrolatum'
BODY_OIL = 'Paraffinum Liquidum, Isopropyl Myristate, Tocopheryl Acetate, Parfum'
BUTTER = 'Butyrospermum Parkii Butter'
RELAXER_LYE = 'Aqua, Petrolatum, Paraffinum Liquidum, Cetearyl Alcohol, Sodium Hydroxide, Ceteareth-20, Propylene Glycol, Lanolin, Sodium Lauryl Sulfate, Parfum'
RELAXER_NOLYE = 'Aqua, Petrolatum, Paraffinum Liquidum, Calcium Hydroxide, Cetearyl Alcohol, Ceteareth-20, Propylene Glycol, Lanolin, Guanidine Carbonate, Parfum'
HAIR_CREAM = 'Aqua, Petrolatum, Paraffinum Liquidum, Lanolin, Cetearyl Alcohol, Glyceryl Stearate, Cera Microcristallina, Glycerin, Tocopheryl Acetate, Parfum, Methylparaben, Propylparaben'
POMADE = 'Petrolatum, Paraffinum Liquidum, Lanolin, Cera Microcristallina, Tocopheryl Acetate, Parfum'
SHAMPOO = 'Aqua, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Sodium Chloride, Glycol Distearate, Cocamide DEA, Glycerin, Polyquaternium-10, Citric Acid, Parfum, Sodium Benzoate, DMDM Hydantoin, Tetrasodium EDTA'
CONDITIONER = 'Aqua, Cetearyl Alcohol, Behentrimonium Chloride, Glycerin, Dimethicone, Isopropyl Myristate, Panthenol, Citric Acid, Parfum, Phenoxyethanol, Methylparaben'
LEAVE_IN = 'Aqua, Cetearyl Alcohol, Glycerin, Behentrimonium Methosulfate, Petrolatum, Paraffinum Liquidum, Dimethicone, Panthenol, Parfum, Phenoxyethanol'
GEL = 'Aqua, PVP, Carbomer, Triethanolamine, Glycerin, Polysorbate 20, Parfum, Phenoxyethanol, Methylparaben'
EDGE = 'Aqua, Glycerin, PVP, Cera Alba, Polysorbate 20, Ricinus Communis Seed Oil, Parfum, Phenoxyethanol'
SPRAY_SHEEN = 'Isobutane, Paraffinum Liquidum, Isopropyl Myristate, Propane, Tocopheryl Acetate, Parfum'
TOOTHPASTE = 'Calcium Carbonate, Aqua, Sorbitol, Hydrated Silica, Sodium Lauryl Sulfate, Aroma, Cellulose Gum, Sodium Monofluorophosphate, Sodium Saccharin, Sodium Silicate, Methylparaben, Propylparaben'
GEL_PASTE = 'Sorbitol, Aqua, Hydrated Silica, PEG-32, Sodium Lauryl Sulfate, Aroma, Cellulose Gum, Sodium Fluoride, Sodium Saccharin, Zinc Sulfate'
MOUTHWASH = 'Aqua, Glycerin, Alcohol, Poloxamer 407, Sodium Fluoride, Cetylpyridinium Chloride, Sodium Saccharin, Aroma, Sodium Benzoate'
ROLL_ON = 'Aqua, Aluminum Chlorohydrate, Steareth-2, Steareth-21, PPG-15 Stearyl Ether, Parfum, Hydroxyethylcellulose'
AEROSOL = 'Butane, Isobutane, Propane, Cyclopentasiloxane, Aluminum Chlorohydrate, Disteardimonium Hectorite, Parfum, Propylene Carbonate'
BODY_SPRAY = 'Alcohol Denat., Butane, Isobutane, Propane, Parfum, Aqua'
EDP = 'Alcohol Denat., Parfum, Aqua'
PERFUME_OIL = 'Parfum, Dipropylene Glycol'
FOUNDATION = 'Aqua, Cyclopentasiloxane, Dimethicone, Isododecane, Glycerin, PEG-10 Dimethicone, Nylon-12, Disteardimonium Hectorite, Sodium Chloride, Phenoxyethanol, Tocopherol, CI 77891, CI 77491, CI 77492, CI 77499'
POWDER = 'Talc, Mica, Zinc Stearate, Dimethicone, Caprylyl Glycol, Phenoxyethanol, CI 77891, CI 77491, CI 77492, CI 77499'
LOOSE_POWDER = 'Talc, Silica, Mica, Zinc Stearate, Phenoxyethanol, CI 77891, CI 77491, CI 77492, CI 77499'
CONCEALER = 'Aqua, Cyclopentasiloxane, Isododecane, Glycerin, Dimethicone, Trimethylsiloxysilicate, Talc, Phenoxyethanol, CI 77891, CI 77491, CI 77492, CI 77499'
PRIMER = 'Cyclopentasiloxane, Dimethicone Crosspolymer, Dimethicone, Silica, Tocopheryl Acetate'
SETTING = 'Aqua, Alcohol Denat., Glycerin, PVP, Polysorbate 20, Phenoxyethanol, Parfum'
LIPSTICK = 'Ricinus Communis Seed Oil, Octyldodecanol, Cera Alba, Polyethylene, Euphorbia Cerifera Wax, Copernicia Cerifera Wax, Tocopheryl Acetate, Parfum, CI 77891, CI 15850, CI 77491, CI 45410'
MATTE_LIQUID = 'Isododecane, Dimethicone, Trimethylsiloxysilicate, Silica, Disteardimonium Hectorite, Phenoxyethanol, Tocopheryl Acetate, CI 77891, CI 15850, CI 77491, CI 45410, CI 19140'
GLOSS = 'Polybutene, Octyldodecanol, Silica Dimethyl Silylate, Tocopheryl Acetate, Aroma, CI 77891, CI 15850'
MASCARA = 'Aqua, Cera Alba, Copernicia Cerifera Wax, Stearic Acid, Triethanolamine, Acacia Senegal Gum, Hydroxyethylcellulose, Phenoxyethanol, CI 77499'
PENCIL = 'Hydrogenated Vegetable Oil, Cera Alba, Synthetic Wax, Tocopheryl Acetate, CI 77499'
BROW = 'Hydrogenated Vegetable Oil, Synthetic Wax, Talc, Stearic Acid, Tocopheryl Acetate, CI 77491, CI 77492, CI 77499'
LIQUID_LINER = 'Aqua, Acrylates Copolymer, Butylene Glycol, Phenoxyethanol, CI 77266'
HIGHLIGHT = 'Mica, Talc, Synthetic Fluorphlogopite, Dimethicone, Zinc Stearate, Phenoxyethanol, CI 77891, CI 77491'
EYESHADOW = 'Talc, Mica, Magnesium Stearate, Dimethicone, Phenoxyethanol, CI 77891, CI 77491, CI 77499, CI 77007'
BLUSH = 'Talc, Mica, Zinc Stearate, Dimethicone, Phenoxyethanol, CI 77891, CI 15850, CI 77491'
CLEANSER = 'Aqua, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Glycerin, Sodium Chloride, Acrylates Copolymer, Parfum, Phenoxyethanol, Disodium EDTA'
GEL_CLEANSER = 'Aqua, Glycerin, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Carbomer, Triethanolamine, Phenoxyethanol, Parfum'
TONER = 'Aqua, Glycerin, Butylene Glycol, Niacinamide, Propanediol, Panthenol, Phenoxyethanol, Ethylhexylglycerin'
SERUM = 'Aqua, Glycerin, Propanediol, Butylene Glycol, Sodium Hyaluronate, Xanthan Gum, Phenoxyethanol, Ethylhexylglycerin'
FACE_CREAM = 'Aqua, Glycerin, Caprylic/Capric Triglyceride, Cetearyl Alcohol, Glyceryl Stearate, Dimethicone, Butylene Glycol, Carbomer, Triethanolamine, Phenoxyethanol, Parfum'
SUNSCREEN = 'Aqua, Homosalate, Ethylhexyl Methoxycinnamate, Butyl Methoxydibenzoylmethane, Octocrylene, Glycerin, Cetearyl Alcohol, Dimethicone, Phenoxyethanol'
MASK = 'Aqua, Kaolin, Glycerin, Bentonite, Butylene Glycol, Phenoxyethanol, Parfum'
GEL_ALOE = 'Aloe Barbadensis Leaf Juice, Glycerin, Carbomer, Triethanolamine, Phenoxyethanol, Parfum'
BABY_LOTION = 'Aqua, Glycerin, Paraffinum Liquidum, Isopropyl Palmitate, Cetyl Alcohol, Glyceryl Stearate, Dimethicone, Carbomer, Parfum, Phenoxyethanol'
BABY_OIL = 'Paraffinum Liquidum, Parfum'
BABY_POWDER = 'Talc, Parfum'
PRICKLY = 'Talc, Zinc Oxide, Menthol, Camphor, Parfum'
HAND_WASH = 'Aqua, Sodium Laureth Sulfate, Sodium Chloride, Cocamidopropyl Betaine, Glycerin, Parfum, Citric Acid, Sodium Benzoate, Tetrasodium EDTA'
SANITIZER = 'Alcohol Denat., Aqua, Glycerin, Carbomer, Aminomethyl Propanol, Parfum'
DEPILATORY = 'Calcium Hydroxide, Barium Sulfide, Talc, Parfum'
AFTERSHAVE = 'Alcohol Denat., Aqua, Glycerin, Menthol, Parfum'
SHAVE_GEL = 'Aqua, Palmitic Acid, Triethanolamine, Isopentane, Sorbitol, Isobutane, Laureth-23, Parfum, Hydroxyethylcellulose'
NAIL = 'Butyl Acetate, Ethyl Acetate, Nitrocellulose, Acetyl Tributyl Citrate, Isopropyl Alcohol, Stearalkonium Bentonite, CI 77891, CI 15850'
LIP_BALM = 'Petrolatum, Cera Alba, Paraffinum Liquidum, Lanolin, Tocopheryl Acetate, Aroma'

SCENT = {  # declared EU allergens a scent usually carries; the scent itself is Parfum
  'rose': 'Citronellol, Geraniol, Linalool',
  'lavender': 'Linalool, Coumarin',
  'citrus': 'Limonene, Citral, Linalool',
  'floral': 'Linalool, Hexyl Cinnamal, Benzyl Salicylate',
  'fresh': 'Limonene, Linalool',
  'woody': 'Coumarin, Linalool',
  'vanilla': 'Coumarin, Benzyl Benzoate',
}


def mix(base, *extra, at=3, allergens=''):
    """Puts the key ingredients near the top of the base list (where they usually sit) and
    the scent's allergens at the end."""
    parts = [p.strip() for p in base.split(',') if p.strip()]
    add = [p.strip() for e in extra for p in e.split(',') if p.strip() and p.strip() not in parts]
    parts = parts[:at] + add + parts[at:]
    if allergens:
        parts += [a.strip() for a in allergens.split(',') if a.strip() not in parts]
    return ', '.join(parts)


rows = []


def P(brand, name, type_, size, specs, inci, year=''):
    single = ',' not in inci
    spec = specs + ('' if single or 'ref=typical' in specs else ('; ' if specs else '') + 'ref=typical')
    spec = (spec + '; market=Nigeria') if spec else 'market=Nigeria'
    rows.append(f'{brand} | {name} | {type_} | {year} | {size} | {spec} | {inci}')


# ---------------------------------------------------------------- soaps
P('dudu-osun', 'Black Soap Classic', 'bar soap', '150 g', 'skin=all,oily,acne-prone; actives=Shea butter, Honey, Lime juice, Camwood (osun), Aloe vera, Cocoa pod ash', BLACK_SOAP)
P('dudu-osun', 'Black Soap Pure (unscented)', 'bar soap', '150 g', 'skin=sensitive,all; ff; actives=Shea butter, Honey, Aloe vera, Cocoa pod ash', BLACK_SOAP.replace(', Parfum', ''))
for scent, extra, al in [('Lime', 'Citrus Aurantifolia Juice', 'citrus'), ('Lemon', 'Citrus Limon Fruit Extract', 'citrus'), ('Rose', 'Rosa Damascena Flower Water', 'rose'),
                         ('Fresh', '', 'fresh'), ('Carrot', 'Daucus Carota Sativa Root Extract', 'fresh'), ('Shea Butter', 'Butyrospermum Parkii Butter', 'floral'),
                         ('Romance', '', 'floral'), ('Nourishing', 'Glycerin', 'floral')]:
    P('joy-nigeria', f'Joy {scent} Beauty Soap', 'bar soap', '150 g / 200 g', f'skin=all{"; actives=" + extra if extra else ""}', mix(SOAP, extra, allergens=SCENT[al]))
for scent, extra, al in [('Cocoa Butter', 'Theobroma Cacao Seed Butter', 'vanilla'), ('Shea', 'Butyrospermum Parkii Butter', 'floral'), ('Aloe Vera', 'Aloe Barbadensis Leaf Juice', 'fresh'), ('Vitamin E', 'Tocopheryl Acetate', 'floral')]:
    P('joy-nigeria', f'Joy {scent} Body Lotion', 'body lotion', '200 ml / 400 ml', f'skin=normal,dry; actives={extra}', mix(LOTION, extra, allergens=SCENT[al]))
for v, extra in [('Cool Menthol', 'Menthol'), ('Cool Mint', 'Menthol, Mentha Piperita Oil'), ('Cool Lemon', 'Menthol, Citrus Limon Peel Oil'), ('Cool Lime', 'Menthol, Citrus Aurantifolia Oil'),
                 ('Cool Original', 'Menthol'), ('Shea Butter', 'Butyrospermum Parkii Butter'), ('Cocoa Butter', 'Theobroma Cacao Seed Butter'), ('Aloe Vera', 'Aloe Barbadensis Leaf Juice'),
                 ('Lavender', 'Lavandula Angustifolia Oil'), ('Rose', 'Rosa Damascena Flower Oil')]:
    P('premier-ng', f'Premier {v} Soap', 'bar soap', '150 g / 200 g', f'skin=all; actives={extra}', mix(SOAP, extra, allergens=SCENT['lavender' if 'Lavender' in v else 'rose' if 'Rose' in v else 'citrus' if ('Lemon' in v or 'Lime' in v) else 'fresh']))
for v, extra in [('Cool', 'Menthol'), ('Cocoa Butter', 'Theobroma Cacao Seed Butter'), ('Shea', 'Butyrospermum Parkii Butter')]:
    P('premier-ng', f'Premier {v} Body Lotion', 'body lotion', '200 ml / 400 ml', f'skin=normal; actives={extra}', mix(LOTION, extra, allergens=SCENT['fresh']))
for v, extra, al in [('Original', '', 'floral'), ('Classic', '', 'floral'), ('Sweet Rose', 'Rosa Damascena Flower Oil', 'rose'), ('Cool Mint', 'Menthol', 'fresh'),
                     ('Shea Butter', 'Butyrospermum Parkii Butter', 'floral'), ('Pure Indulgence', 'Glycerin', 'floral')]:
    P('imperial-leather', f'{v} Soap', 'bar soap', '150 g', 'skin=all' + (f'; actives={extra}' if extra else ''), mix(SOAP, extra, allergens=SCENT[al]))
    P('imperial-leather', f'{v} Shower Gel', 'body wash', '250 ml / 500 ml', 'skin=all' + (f'; actives={extra}' if extra else ''), mix(HAND_WASH, extra, allergens=SCENT[al]))
for v, extra in [('Original', 'Glycerin'), ('Sensitive', 'Aloe Barbadensis Leaf Juice'), ('Fresh Lime', 'Citrus Aurantifolia Oil'), ('Strawberry Burst', 'Fragaria Vesca Fruit Extract'), ('Coconut & Shea', 'Cocos Nucifera Oil, Butyrospermum Parkii Butter')]:
    P('carex', f'Carex {v} Antibacterial Hand Wash', 'body wash', '250 ml', f'skin=hands; claim=Antibacterial; actives={extra}, Benzalkonium Chloride', mix(HAND_WASH, extra, 'Benzalkonium Chloride', allergens=SCENT['fresh']))
P('carex', 'Carex Hand Sanitiser Gel', 'body wash', '50 ml / 250 ml', 'skin=hands; alcohol=70%', SANITIZER)
for v, extra in [('Total 10', 'Glycerin'), ('Lemon Fresh', 'Citrus Limon Peel Oil'), ('Mild Care', 'Butyrospermum Parkii Butter'), ('Cool Fresh', 'Menthol'), ('Nature Pure', 'Aloe Barbadensis Leaf Juice'), ('Herbal', 'Melaleuca Alternifolia Leaf Oil')]:
    P('lifebuoy', f'Lifebuoy {v} Soap', 'bar soap', '70 g / 110 g', f'skin=all; claim=Germ protection; actives={extra}', mix(SOAP, extra, 'Thymol, Terpineol', allergens=SCENT['fresh']))
    P('lifebuoy', f'Lifebuoy {v} Hand Wash', 'body wash', '200 ml / 500 ml', f'skin=hands; claim=Germ protection; actives={extra}', mix(HAND_WASH, extra, 'Thymol, Terpineol', allergens=SCENT['fresh']))
for v, extra in [('Original', 'Pinus Sylvestris Leaf Oil'), ('Cool', 'Menthol'), ('Re-energize', 'Citrus Aurantium Dulcis Peel Oil'), ('Skincare', 'Glycerin'), ('Sensitive', 'Aloe Barbadensis Leaf Juice')]:
    P('dettol', f'Dettol {v} Antibacterial Soap', 'bar soap', '70 g / 110 g', f'skin=all; claim=Antibacterial; actives=Trichlorocarbanilide, {extra}', mix(SOAP, 'Trichlorocarbanilide', extra, allergens=SCENT['fresh']))
    P('dettol', f'Dettol {v} Antibacterial Hand Wash', 'body wash', '200 ml', f'skin=hands; claim=Antibacterial; actives=Benzalkonium chloride, {extra}', mix(HAND_WASH, 'Benzalkonium Chloride', extra, allergens=SCENT['fresh']))
    P('dettol', f'Dettol {v} Shower Gel', 'body wash', '250 ml / 500 ml', f'skin=all; actives={extra}', mix(HAND_WASH, 'Benzalkonium Chloride', extra, allergens=SCENT['fresh']))
P('dettol', 'Dettol Instant Hand Sanitizer', 'body wash', '50 ml / 200 ml', 'skin=hands; alcohol=about 70%', SANITIZER)
P('tura', 'Tura Germicidal Soap', 'bar soap', '65 g / 150 g', 'skin=all; claim=Germicidal; actives=Triclocarban', mix(SOAP, 'Triclocarban', allergens=SCENT['fresh']))
P('tura', 'Tura Soap with Aloe Vera', 'bar soap', '65 g', 'skin=all; actives=Aloe vera, Triclocarban', mix(SOAP, 'Triclocarban, Aloe Barbadensis Leaf Juice', allergens=SCENT['fresh']))
for v, extra, al in [('Soft Rose', 'Rosa Damascena Flower Oil', 'rose'), ('Soft Touch', 'Glycerin', 'floral'), ('Velvet Touch', 'Glycerin', 'floral'), ('Fresh Splash', 'Citrus Limon Peel Oil', 'citrus'),
                     ('Black Orchid', 'Orchid Extract', 'floral'), ('Jasmine', 'Jasminum Officinale Flower Extract', 'floral'), ('Bright Glow', 'Glycerin', 'floral'), ('Silk', 'Hydrolyzed Silk', 'floral')]:
    P('lux', f'{v} Beauty Soap', 'bar soap', '75 g / 150 g', f'skin=all; actives={extra}', mix(SOAP, extra, allergens=SCENT[al]))
# ---------------------------------------------------------------- body
LOTION_LINES = {
    'nivea': [
        ('Cocoa Butter Body Lotion', 'skin=dry', 'Theobroma Cacao Seed Butter, Tocopherol', 'vanilla'),
        ('Nourishing Cocoa Body Lotion', 'skin=dry', 'Theobroma Cacao Seed Butter, Cocos Nucifera Oil', 'vanilla'),
        ('Natural Glow Even Tone Body Lotion', 'skin=uneven tone; actives=Vitamin C, Niacinamide', 'Ascorbyl Glucoside, Niacinamide', 'floral'),
        ('Perfect & Radiant Body Lotion', 'skin=uneven tone', 'Niacinamide, Tocopherol', 'floral'),
        ('Rich Nourishing Body Lotion', 'skin=very dry', 'Prunus Amygdalus Dulcis Oil, Tocopherol', 'floral'),
        ('Express Hydration Body Lotion', 'skin=normal', 'Sea Salt, Algae Extract', 'fresh'),
        ('Aloe & Hydration Body Lotion', 'skin=normal', 'Aloe Barbadensis Leaf Juice', 'fresh'),
        ('Shea Smooth Body Lotion', 'skin=dry', 'Butyrospermum Parkii Butter', 'floral'),
        ('Cocoa Nourish Body Cream', 'skin=very dry', 'Theobroma Cacao Seed Butter', 'vanilla'),
        ('Soft Moisturising Creme', 'skin=all; actives=Jojoba oil, Vitamin E', 'Simmondsia Chinensis Seed Oil, Tocopheryl Acetate', 'floral'),
    ],
    'vaseline': [
        ('Cocoa Radiant Body Lotion', 'skin=dry; actives=Cocoa butter, Glycerin', 'Theobroma Cacao Seed Butter', 'vanilla'),
        ('Healthy Bright Body Lotion', 'skin=dull,uneven; actives=Vitamin B3, Glycerin', 'Niacinamide', 'floral'),
        ('Aloe Soothe Body Lotion', 'skin=normal; actives=Aloe vera', 'Aloe Barbadensis Leaf Juice', 'fresh'),
        ('Essential Even Tone Body Lotion', 'skin=uneven; actives=Vitamin B3', 'Niacinamide, Ascorbyl Glucoside', 'floral'),
        ('Gluta-Hya Dewy Radiance Serum Lotion', 'skin=dull; actives=Glutathione precursor (GlutaGlow), Hyaluronic acid', 'Glutathione, Sodium Hyaluronate, Niacinamide', 'floral'),
        ('Intensive Care Cocoa Glow Body Lotion', 'skin=dry', 'Theobroma Cacao Seed Butter, Cocos Nucifera Oil', 'vanilla'),
    ],
    'jergens': [
        ('Original Scent Dry Skin Moisturizer', 'skin=dry; actives=Cherry-almond essence', 'Prunus Amygdalus Dulcis Oil', 'floral'),
        ('Shea Butter Deep Conditioning Moisturizer', 'skin=dry', 'Butyrospermum Parkii Butter', 'floral'),
        ('Natural Glow Daily Moisturizer', 'skin=all; actives=Dihydroxyacetone (gradual tan)', 'Dihydroxyacetone', 'floral'),
        ('Ultra Healing Moisturizer', 'skin=extra dry', 'Hydrolyzed Collagen, Tocopheryl Acetate', 'floral'),
    ],
    'clere': [
        ('Clere Glycerine Body Lotion', 'skin=dry; actives=Glycerine', 'Glycerin', 'floral'),
        ('Clere Cocoa Butter Body Lotion', 'skin=dry', 'Theobroma Cacao Seed Butter', 'vanilla'),
        ('Clere Shea Butter Body Lotion', 'skin=dry', 'Butyrospermum Parkii Butter', 'floral'),
        ('Clere Even Tone Body Lotion', 'skin=uneven', 'Niacinamide', 'floral'),
        ('Clere Men Body Lotion', 'skin=men', 'Glycerin, Menthol', 'woody'),
        ('Clere Glycerine Body Cream', 'skin=very dry', 'Glycerin, Petrolatum', 'floral'),
    ],
    'palmers': [
        ('Cocoa Butter Formula Body Lotion', 'skin=dry; actives=Cocoa butter, Vitamin E', 'Theobroma Cacao Seed Butter, Tocopheryl Acetate', 'vanilla'),
        ('Cocoa Butter Formula Daily Skin Therapy Solid', 'skin=very dry', 'Theobroma Cacao Seed Butter, Cera Alba', 'vanilla'),
        ('Cocoa Butter Formula Massage Cream for Stretch Marks', 'skin=pregnancy,stretch marks', 'Theobroma Cacao Seed Butter, Centella Asiatica Extract, Elastin', 'vanilla'),
        ('Shea Formula Raw Shea Body Lotion', 'skin=dry', 'Butyrospermum Parkii Butter', 'floral'),
        ('Coconut Oil Formula Body Lotion', 'skin=dry', 'Cocos Nucifera Oil', 'vanilla'),
        ('Skin Success Eventone Fade Milk', 'skin=uneven', 'Niacinamide, Tocopheryl Acetate', 'floral'),
    ],
}
for brand, lines in LOTION_LINES.items():
    for name, spec, extra, al in lines:
        if 'actives=' not in spec:
            spec += f'; actives={extra}'
        base = CREAM if 'Cream' in name or 'Creme' in name or 'Solid' in name else LOTION
        P(brand, name, 'body lotion', '200 ml / 400 ml', spec, mix(base, extra, allergens=SCENT[al]))

for name, extra in [('Original Pure Petroleum Jelly', ''), ('Blue Seal Petroleum Jelly', ''), ('Cocoa Butter Petroleum Jelly', 'Theobroma Cacao Seed Butter, Parfum'),
                    ('Aloe Fresh Petroleum Jelly', 'Aloe Barbadensis Leaf Extract, Parfum'), ('Baby Petroleum Jelly', 'Parfum')]:
    P('vaseline', name, 'balm', '50 ml / 100 ml / 250 ml', 'skin=all,very dry', mix(JELLY, extra, at=1))
P('vaseline', 'Lip Therapy Original', 'lip balm', '7 g', 'lips=dry', 'Petrolatum')
P('vaseline', 'Lip Therapy Cocoa Butter', 'lip balm', '7 g', 'lips=dry', mix(JELLY, 'Theobroma Cacao Seed Butter, Aroma', at=1))
P('vaseline', 'Lip Therapy Rosy Lips', 'lip balm', '7 g', 'lips=dry', mix(JELLY, 'Rosa Centifolia Flower Oil, Prunus Amygdalus Dulcis Oil, CI 15850', at=1))

P('ponds', "Pond's Cold Cream", 'moisturizer', '100 ml / 250 ml', 'skin=dry; claim=Cleanses and moisturises', 'Paraffinum Liquidum, Aqua, Cera Alba, Paraffin, Ceresin, Sodium Borate, Parfum, Methylparaben, Propylparaben')
P('ponds', "Pond's Vanishing Cream", 'moisturizer', '100 ml', 'skin=normal,oily', mix(FACE_CREAM, 'Stearic Acid'))
P('ponds', "Pond's Bright Beauty Serum Cream", 'moisturizer', '50 g', 'skin=dull; actives=Niacinamide, Gluta-Boost', mix(FACE_CREAM, 'Niacinamide, Glutathione'))
P('ponds', "Pond's Bright Beauty Facial Foam", 'cleanser', '100 g', 'skin=dull; actives=Niacinamide', mix(CLEANSER, 'Niacinamide'))
P('ponds', "Pond's Pure Bright Charcoal Facial Foam", 'cleanser', '100 g', 'skin=oily; actives=Activated charcoal', mix(CLEANSER, 'Charcoal Powder'))
P('ponds', "Pond's Dreamflower Fragrant Talc", 'baby', '100 g / 200 g', 'skin=all', mix(BABY_POWDER, '', at=1, allergens=SCENT['floral']))
P('glow-and-lovely', 'Glow & Lovely Advanced Multivitamin Cream', 'moisturizer', '50 g / 100 g', 'skin=dull; actives=Niacinamide, Vitamin C, Vitamin E', mix(FACE_CREAM, 'Niacinamide, Ascorbyl Glucoside, Tocopheryl Acetate'))
P('glow-and-lovely', 'Glow & Lovely Ayurvedic Care Cream', 'moisturizer', '50 g', 'skin=dull; actives=Saffron, Turmeric, Niacinamide', mix(FACE_CREAM, 'Niacinamide, Crocus Sativus Flower Extract, Curcuma Longa Root Extract'))

for name, extra, al in [('Pure Shea Butter (unrefined)', '', ''), ('Shea Butter with Lavender', 'Lavandula Angustifolia Oil', 'lavender'), ('Shea Butter with Coconut', 'Cocos Nucifera Oil', ''),
                        ('Whipped Body Butter: Lemongrass', 'Cymbopogon Citratus Leaf Oil, Cocos Nucifera Oil', 'citrus'), ('Whipped Body Butter: Vanilla', 'Cocos Nucifera Oil, Vanilla Planifolia Fruit Extract', 'vanilla'),
                        ('Body Oil: Coconut & Almond', 'Cocos Nucifera Oil, Prunus Amygdalus Dulcis Oil', ''), ('African Black Soap (liquid)', 'Aqua, Potassium Palm Kernelate, Glycerin, Mel', '')]:
    inci = mix(BUTTER, extra, at=1, allergens=SCENT.get(al, '')) if 'Oil' not in name.split(':')[0] and 'Soap' not in name else ('Cocos Nucifera Oil, Prunus Amygdalus Dulcis Oil, Tocopherol' if 'Oil' in name else mix('Aqua, Potassium Palm Kernelate, Glycerin, Mel', 'Butyrospermum Parkii Butter, Theobroma Cacao Pod Ash'))
    P('arami-essentials', name, 'body lotion' if 'Soap' not in name else 'body wash', '200 g / 250 ml', 'skin=dry,all; ff' if not al else 'skin=dry,all', inci)

# ---------------------------------------------------------------- hair (Nature's Gentle Touch and the relaxer aisle)
NGT = [
    ('Hair & Skin Moisturising Lotion', 'hair treatment', HAIR_CREAM, 'Cocos Nucifera Oil, Glycerin'),
    ('Hair Cream with Coconut Oil', 'styling', HAIR_CREAM, 'Cocos Nucifera Oil'),
    ('Hair Cream with Shea Butter', 'styling', HAIR_CREAM, 'Butyrospermum Parkii Butter'),
    ('Hair Cream with Olive Oil', 'styling', HAIR_CREAM, 'Olea Europaea Fruit Oil'),
    ('Hair Cream with Avocado', 'styling', HAIR_CREAM, 'Persea Gratissima Oil'),
    ('Hair Food Pomade', 'styling', POMADE, 'Sulfur, Ricinus Communis Seed Oil'),
    ('Super Relaxer Kit (Regular)', 'styling', RELAXER_LYE, 'Cocos Nucifera Oil'),
    ('Super Relaxer Kit (Super)', 'styling', RELAXER_LYE, 'Cocos Nucifera Oil'),
    ('Moisturising Shampoo', 'shampoo', SHAMPOO, 'Cocos Nucifera Oil, Aloe Barbadensis Leaf Juice'),
    ('Neutralising Shampoo', 'shampoo', SHAMPOO, 'Citric Acid'),
    ('Deep Conditioner', 'conditioner', CONDITIONER, 'Hydrolyzed Keratin'),
    ('Styling Gel (Black)', 'styling', GEL, 'Aloe Barbadensis Leaf Juice'),
    ('Styling Gel (Clear)', 'styling', GEL, 'Aloe Barbadensis Leaf Juice'),
    ('Edge Control', 'styling', EDGE, 'Ricinus Communis Seed Oil'),
    ('Hair Spray Sheen', 'hair oil', SPRAY_SHEEN, 'Cocos Nucifera Oil'),
    ('Body Lotion Cocoa Butter', 'body lotion', LOTION, 'Theobroma Cacao Seed Butter'),
    ('Body Lotion Shea Butter', 'body lotion', LOTION, 'Butyrospermum Parkii Butter'),
]
for name, t, base, extra in NGT:
    P('natures-gentle-touch', name, t, '', f'actives={extra}' + ('; caution=Contains sodium hydroxide: strand test, gloves, follow the timing' if 'RELAXER' in name.upper() else ''), mix(base, extra))

RELAX = [
    ('dark-and-lovely', ['Healthy-Gloss 5 No-Lye Relaxer Kit (Regular)', 'Healthy-Gloss 5 No-Lye Relaxer Kit (Super)'], RELAXER_NOLYE, 'Butyrospermum Parkii Butter, Ricinus Communis Seed Oil'),
    ('dark-and-lovely', ['Beautiful Beginnings Children\'s No-Mistake Relaxer'], RELAXER_NOLYE, 'Butyrospermum Parkii Butter'),
    ('ors', ['Olive Oil Built-In Protection Full Application No-Lye Relaxer (Normal)', 'Olive Oil Built-In Protection Full Application No-Lye Relaxer (Extra Strength)'], RELAXER_NOLYE, 'Olea Europaea Fruit Oil'),
    ('motions', ['Silkening Shine Smooth & Silken Hair Relaxer (Regular)', 'Silkening Shine Smooth & Silken Hair Relaxer (Super)'], RELAXER_NOLYE, 'Olea Europaea Fruit Oil, Hydrolyzed Silk'),
    ('just-for-me', ['No-Lye Conditioning Crème Relaxer Kit'], RELAXER_NOLYE, 'Butyrospermum Parkii Butter, Cocos Nucifera Oil'),
    ('profectiv', ['MegaGrowth No-Lye Relaxer'], RELAXER_NOLYE, 'Panthenol, Hydrolyzed Keratin'),
]
for brand, names, base, extra in RELAX:
    for n in names:
        P(brand, n, 'styling', '', f'actives={extra}; caution=Relaxer: strand test, do not use on a damaged scalp, follow the timing', mix(base, extra))
HAIR_MORE = [
    ('dark-and-lovely', 'Au Naturale Moisture Lock Leave-In Conditioner', 'hair treatment', LEAVE_IN, 'Butyrospermum Parkii Butter, Cocos Nucifera Oil'),
    ('dark-and-lovely', 'Amla Legend Rejuvenating Shampoo', 'shampoo', SHAMPOO, 'Phyllanthus Emblica Fruit Extract'),
    ('dark-and-lovely', 'Hair Moisturiser (Shea & Coconut)', 'styling', HAIR_CREAM, 'Butyrospermum Parkii Butter, Cocos Nucifera Oil'),
    ('ors', 'Olive Oil Moisturizing Hair Lotion', 'hair treatment', LEAVE_IN, 'Olea Europaea Fruit Oil'),
    ('ors', 'Olive Oil Edge Control Hair Gel', 'styling', EDGE, 'Olea Europaea Fruit Oil'),
    ('ors', 'Olive Oil Replenishing Conditioner', 'conditioner', CONDITIONER, 'Olea Europaea Fruit Oil'),
    ('ors', 'Olive Oil Creamy Aloe Shampoo', 'shampoo', SHAMPOO, 'Olea Europaea Fruit Oil, Aloe Barbadensis Leaf Juice'),
    ('ors', 'Olive Oil Nourishing Sheen Spray', 'hair oil', SPRAY_SHEEN, 'Olea Europaea Fruit Oil'),
    ('motions', 'Weightless Daily Oil Moisturizer', 'hair oil', BODY_OIL, 'Olea Europaea Fruit Oil'),
    ('motions', 'Lavish Conditioning Shampoo', 'shampoo', SHAMPOO, 'Hydrolyzed Silk'),
    ('just-for-me', 'Curl Peace Detangling Leave-In', 'hair treatment', LEAVE_IN, 'Butyrospermum Parkii Butter'),
    ('profectiv', 'MegaGrowth Daily Anti-Breakage Strengthener', 'hair treatment', LEAVE_IN, 'Panthenol, Hydrolyzed Keratin'),
    ('profectiv', 'MegaGrowth Healthy Scalp Anti-Breakage Hair Oil', 'hair oil', BODY_OIL, 'Ricinus Communis Seed Oil, Mentha Piperita Oil'),
    ('cantu', 'Shea Butter Coconut Curling Cream', 'styling', LEAVE_IN, 'Butyrospermum Parkii Butter, Cocos Nucifera Oil'),
    ('cantu', 'Shea Butter Moisturizing Curl Activator Cream', 'styling', LEAVE_IN, 'Butyrospermum Parkii Butter'),
    ('cantu', 'Shea Butter Sulfate-Free Cleansing Cream Shampoo', 'shampoo', 'Aqua, Cocamidopropyl Betaine, Sodium Cocoyl Isethionate, Glycerin, Polyquaternium-10, Citric Acid, Parfum, Phenoxyethanol', 'Butyrospermum Parkii Butter'),
    ('cantu', 'Shea Butter Hydrating Cream Conditioner', 'conditioner', CONDITIONER, 'Butyrospermum Parkii Butter'),
    ('cantu', 'Shea Butter Edge Stay Gel', 'styling', EDGE, 'Butyrospermum Parkii Butter'),
    ('clere', 'Clere Hair Food', 'styling', POMADE, 'Glycerin'),
    ('mielle', 'Rosemary Mint Strengthening Shampoo', 'shampoo', SHAMPOO, 'Rosmarinus Officinalis Leaf Extract, Mentha Piperita Oil, Biotin'),
    ('mielle', 'Rosemary Mint Strengthening Leave-In Conditioner', 'hair treatment', LEAVE_IN, 'Rosmarinus Officinalis Leaf Extract, Biotin'),
    ('mielle', 'Rosemary Mint Strengthening Edge Gel', 'styling', EDGE, 'Rosmarinus Officinalis Leaf Oil, Biotin'),
    ('tresemme', 'Keratin Smooth Shampoo', 'shampoo', SHAMPOO, 'Hydrolyzed Keratin, Argania Spinosa Kernel Oil'),
    ('tresemme', 'Keratin Smooth Conditioner', 'conditioner', CONDITIONER, 'Hydrolyzed Keratin, Argania Spinosa Kernel Oil'),
    ('sunsilk', 'Thick & Long Shampoo', 'shampoo', SHAMPOO, 'Hydrolyzed Keratin'),
    ('sunsilk', 'Coconut Water & Aloe Vera Shampoo', 'shampoo', SHAMPOO, 'Cocos Nucifera Water, Aloe Barbadensis Leaf Juice'),
    ('head-and-shoulders', 'Anti-Dandruff Shampoo Cool Menthol', 'shampoo', SHAMPOO, 'Zinc Pyrithione, Menthol'),
    ('head-and-shoulders', 'Anti-Dandruff Shampoo Supreme Moisture', 'shampoo', SHAMPOO, 'Zinc Pyrithione, Argania Spinosa Kernel Oil'),
]
for brand, name, t, base, extra in HAIR_MORE:
    P(brand, name, t, '', f'actives={extra}', mix(base, extra))

# ---------------------------------------------------------------- oral care
ORAL = [
    ('macleans', 'Macleans Freshmint Toothpaste', TOOTHPASTE, 'Mentha Piperita Oil', 'fluoride=Sodium monofluorophosphate'),
    ('macleans', 'Macleans Herbal Toothpaste', TOOTHPASTE, 'Eugenia Caryophyllus Bud Oil, Chamomilla Recutita Flower Extract', 'fluoride=Sodium monofluorophosphate'),
    ('macleans', 'Macleans Whitening Toothpaste', TOOTHPASTE, 'Hydrated Silica, Pentasodium Triphosphate', 'fluoride=Sodium monofluorophosphate'),
    ('macleans', 'Macleans Milk Teeth (children)', TOOTHPASTE.replace('Calcium Carbonate', 'Sorbitol'), 'Xylitol', 'fluoride=low (children)'),
    ('pepsodent', 'Pepsodent Original Germicheck', TOOTHPASTE, 'Zinc Citrate', 'fluoride=Sodium monofluorophosphate'),
    ('pepsodent', 'Pepsodent Herbal', TOOTHPASTE, 'Eugenia Caryophyllus Bud Oil, Azadirachta Indica Leaf Extract', 'fluoride=Sodium monofluorophosphate'),
    ('pepsodent', 'Pepsodent Whitening', TOOTHPASTE, 'Pentasodium Triphosphate', 'fluoride=Sodium monofluorophosphate'),
    ('pepsodent', 'Pepsodent Sensitive Expert', TOOTHPASTE, 'Potassium Citrate', 'fluoride=Sodium monofluorophosphate; teeth=sensitive'),
    ('pepsodent', 'Pepsodent Kids (Strawberry)', TOOTHPASTE.replace('Calcium Carbonate', 'Sorbitol'), 'Aroma', 'fluoride=low (children)'),
    ('closeup', 'Close-Up Red Hot Gel Toothpaste', GEL_PASTE, 'Menthol, CI 16255', 'fluoride=Sodium fluoride'),
    ('closeup', 'Close-Up Menthol Fresh Gel Toothpaste', GEL_PASTE, 'Menthol, CI 42090', 'fluoride=Sodium fluoride'),
    ('closeup', 'Close-Up Herbal Gel Toothpaste', GEL_PASTE, 'Eugenia Caryophyllus Bud Oil, CI 42053', 'fluoride=Sodium fluoride'),
    ('closeup', 'Close-Up White Now Toothpaste', GEL_PASTE, 'Hydrated Silica, CI 74160', 'fluoride=Sodium fluoride'),
    ('oral-b', 'Oral-B Pro-Expert Complete 7 Toothpaste', TOOTHPASTE.replace('Calcium Carbonate', 'Sorbitol'), 'Stannous Fluoride', 'fluoride=Stannous fluoride'),
    ('colgate', 'Colgate Maximum Cavity Protection', TOOTHPASTE, 'Calcium Carbonate', 'fluoride=Sodium monofluorophosphate'),
    ('colgate', 'Colgate Herbal', TOOTHPASTE, 'Eucalyptus Globulus Leaf Oil, Chamomilla Recutita Flower Extract', 'fluoride=Sodium monofluorophosphate'),
    ('colgate', 'Colgate Max Fresh Cooling Crystals', GEL_PASTE, 'Menthol', 'fluoride=Sodium fluoride'),
    ('dabur', 'Dabur Herbal Toothpaste with Clove', TOOTHPASTE, 'Eugenia Caryophyllus Bud Oil', 'fluoride=Sodium monofluorophosphate'),
    ('dabur', 'Dabur Herbal Toothpaste with Neem', TOOTHPASTE, 'Azadirachta Indica Leaf Extract', 'fluoride=Sodium monofluorophosphate'),
    ('dabur', 'Dabur Herbal Toothpaste with Charcoal', TOOTHPASTE, 'Charcoal Powder', 'fluoride=Sodium monofluorophosphate'),
    ('dabur', 'Dabur Herbal Toothpaste with Ginger', TOOTHPASTE, 'Zingiber Officinale Root Extract', 'fluoride=Sodium monofluorophosphate'),
    ('dabur', 'Dabur Herbal Toothpaste with Lemon & Salt', TOOTHPASTE, 'Citrus Limon Peel Oil, Sodium Chloride', 'fluoride=Sodium monofluorophosphate'),
    ('dabur', 'Dabur Red Toothpaste', TOOTHPASTE, 'Eugenia Caryophyllus Bud Oil, Zingiber Officinale Root Extract, Piper Nigrum Fruit Extract', 'fluoride=none'),
    ('dabur', 'Dabur Miswak Toothpaste', TOOTHPASTE, 'Salvadora Persica Root Extract', 'fluoride=Sodium monofluorophosphate'),
    ('sensodyne', 'Sensodyne Rapid Relief', GEL_PASTE, 'Strontium Acetate', 'fluoride=Sodium fluoride; teeth=sensitive'),
    ('sensodyne', 'Sensodyne Extra Fresh', GEL_PASTE, 'Potassium Nitrate', 'fluoride=Sodium fluoride; teeth=sensitive'),
    ('listerine', 'Listerine Cool Mint Mouthwash', MOUTHWASH.replace('Cetylpyridinium Chloride, ', ''), 'Eucalyptol, Menthol, Methyl Salicylate, Thymol', 'claim=Antiseptic essential oils'),
    ('listerine', 'Listerine Total Care Mouthwash', MOUTHWASH, 'Eucalyptol, Menthol, Thymol, Zinc Chloride', 'fluoride=Sodium fluoride'),
]
for brand, name, base, extra, spec in ORAL:
    t = 'mouthwash' if 'Mouthwash' in name else 'toothpaste'
    P(brand, name, t, '' , spec + f'; actives={extra}', mix(base, extra))

# ---------------------------------------------------------------- deodorants and fragrance
DEO = [
    ('nivea', ['Black & White Invisible Original', 'Black & White Invisible Clear', 'Fresh Natural', 'Dry Comfort', 'Pearl & Beauty', 'Fresh Flower', 'Even Tone (Natural Glow)']),
    ('nivea-men', ['Black & White Invisible', 'Fresh Active', 'Cool Kick', 'Deep Black Carbon', 'Dry Impact', 'Silver Protect']),
    ('rexona', ['Women Shower Clean', 'Women Powder Dry', 'Women Cotton Dry', 'Women Invisible Black & White', 'Men Cobalt Dry', 'Men Ice Cool', 'Men Invisible', 'Men Sport Defence', 'Men Quantum Dry']),
    ('sure', ['Women Cotton Dry', 'Men Active Dry', 'Men Invisible Ice']),
    ('dove', ['Original', 'Invisible Dry', 'Go Fresh Cucumber & Green Tea', 'Men+Care Clean Comfort']),
    ('enchanteur', ['Romantic', 'Charming', 'Enticing', 'Alluring']),
    ('axe', ['Dark Temptation', 'Black', 'Apollo', 'Africa', 'Gold Temptation', 'Ice Chill']),
]
for brand, names in DEO:
    for n in names:
        al = SCENT['floral'] if brand in ('enchanteur', 'dove') or 'Women' in n or brand == 'nivea' and 'men' not in brand else SCENT['woody']
        if brand in ('axe', 'enchanteur'):
            P(brand, f'{n} Body Spray', 'deodorant', '150 ml', 'type=body spray (deodorant, not antiperspirant)', mix(BODY_SPRAY, '', allergens=al))
            if brand == 'enchanteur':
                P(brand, f'{n} Perfumed Talc', 'baby', '125 g / 250 g', 'skin=all', mix(BABY_POWDER, '', at=1, allergens=al))
                P(brand, f'{n} Perfumed Body Lotion', 'body lotion', '250 ml', 'skin=normal', mix(LOTION, '', allergens=al))
            continue
        P(brand, f'{n} Antiperspirant Roll-On', 'deodorant', '50 ml', 'protection=48 hours; actives=Aluminium chlorohydrate', mix(ROLL_ON, '', allergens=al))
        P(brand, f'{n} Antiperspirant Spray', 'deodorant', '150 ml', 'protection=48 hours; actives=Aluminium chlorohydrate', mix(AEROSOL, '', allergens=al))

FRAG = {
    'lattafa': ['Khamrah', 'Asad', 'Yara', 'Yara Moi', 'Yara Tous', 'Ana Abiyedh', 'Raghba', 'Oud Mood', 'Fakhar (Black)', 'Fakhar (Rose)', 'Bade\'e Al Oud: Oud for Glory', 'Bade\'e Al Oud: Amethyst', 'Bade\'e Al Oud: Sublime', 'Ajwad', 'Hayaati', 'Qaed Al Fursan', 'Maahir', 'Musamam', 'Nebras', 'Mayar', 'Haya', 'Ishq Al Shuyukh', 'Emeer', 'Teriaq'],
    'armaf': ['Club de Nuit Intense Man', 'Club de Nuit Woman', 'Club de Nuit Milestone', 'Club de Nuit Untold', 'Club de Nuit Sillage', 'Club de Nuit Iconic', 'Odyssey Homme', 'Odyssey Mandarin Sky', 'Odyssey Aoud', 'Tres Nuit', 'Hunter Intense', 'Ventana'],
    'swiss-arabian': ['Shaghaf Oud', 'Kashkha', 'Layali', 'Casablanca', 'Rasheeqa', 'Dehn El Oud Malaki'],
    'rasasi': ['Hawas for Him', 'Hawas for Her', 'La Yuqawam', 'Daarej', 'Fattan'],
    'fogg': ['Scent Impressio', 'Scent Xtremo', 'Scent Beautiful Secret', 'Scent Intense Oud', 'Master Oak', 'Master Royal', 'Napoleon', 'Marco'],
}
for brand, names in FRAG.items():
    for n in names:
        if brand == 'fogg' and not n.startswith('Scent'):
            P(brand, f'Fogg {n} Body Spray', 'fragrance', '150 ml', 'type=body spray; concentration=no gas formula', mix(BODY_SPRAY, '', allergens=SCENT['woody']))
            continue
        P(brand, f'{n} Eau de Parfum', 'fragrance', '100 ml', 'type=Eau de Parfum; note=Allergens vary by scent: read the box', EDP)
for n in ['Choco Musk', 'White Musk', 'Silver', 'Soft', 'Dakar', 'Rose', 'Sultan', 'Lovely', 'Daniah', 'Bakhour', 'Golden Sand', 'Dalal', 'Diamond', 'Original Musk']:
    P('al-rehab', f'{n} Concentrated Perfume Oil', 'fragrance', '6 ml', 'type=Perfume oil (alcohol-free roll-on)', PERFUME_OIL)
    if n in ('Choco Musk', 'White Musk', 'Silver', 'Soft', 'Dakar', 'Sultan'):
        P('al-rehab', f'{n} Eau de Parfum Spray', 'fragrance', '50 ml', 'type=Eau de Parfum', EDP)

# ---------------------------------------------------------------- makeup
ZARON = [
    ('Pressed Powder', 'powder', POWDER), ('Loose Setting Powder', 'powder', LOOSE_POWDER), ('Liquid Foundation', 'foundation', FOUNDATION), ('Cream Foundation Stick', 'foundation', 'Isododecane, Cera Microcristallina, Dimethicone, Polyethylene, Talc, Phenoxyethanol, CI 77891, CI 77491, CI 77492, CI 77499'),
    ('Concealer', 'concealer', CONCEALER), ('Face Primer', 'primer', PRIMER), ('Setting Spray', 'setting spray', SETTING), ('Matte Lipstick', 'lipstick', LIPSTICK), ('Liquid Matte Lipstick', 'lipstick', MATTE_LIQUID),
    ('Lip Gloss', 'lip gloss', GLOSS), ('Lip Liner Pencil', 'lipstick', PENCIL.replace('CI 77499', 'CI 77491, CI 15850')), ('Eyebrow Pencil', 'brow', BROW), ('Brow Pomade', 'brow', 'Isododecane, Cera Microcristallina, Trimethylsiloxysilicate, Talc, Phenoxyethanol, CI 77491, CI 77492, CI 77499'),
    ('Volumising Mascara', 'mascara', MASCARA), ('Liquid Eyeliner', 'eyeliner', LIQUID_LINER), ('Kohl Eye Pencil', 'eyeliner', PENCIL), ('Eyeshadow Palette', 'eyeshadow', EYESHADOW), ('Highlighter', 'highlighter', HIGHLIGHT),
    ('Blush', 'blush', BLUSH), ('Bronzer / Contour', 'bronzer', POWDER), ('Makeup Remover Wipes', 'cleanser', 'Aqua, Glycerin, Propylene Glycol, PEG-40 Hydrogenated Castor Oil, Phenoxyethanol, Aloe Barbadensis Leaf Juice'),
]
for name, t, base in ZARON:
    P('zaron', f'Zaron {name}', t, '', 'note=Shades for medium to deep skin', base)
TARA = [
    ('Pressed Powder', 'powder', POWDER), ('Loose Powder', 'powder', LOOSE_POWDER), ('Liquid Foundation', 'foundation', FOUNDATION), ('Concealer', 'concealer', CONCEALER), ('Lipstick', 'lipstick', LIPSTICK),
    ('Matte Liquid Lipstick', 'lipstick', MATTE_LIQUID), ('Lip Gloss', 'lip gloss', GLOSS), ('Eyebrow Pencil', 'brow', BROW), ('Mascara', 'mascara', MASCARA), ('Liquid Eyeliner', 'eyeliner', LIQUID_LINER),
    ('Eyeshadow Palette', 'eyeshadow', EYESHADOW), ('Blush', 'blush', BLUSH), ('Highlighter', 'highlighter', HIGHLIGHT), ('Setting Spray', 'setting spray', SETTING), ('Primer', 'primer', PRIMER),
]
for name, t, base in TARA:
    P('house-of-tara', f'Tara {name}', t, '', 'note=Shades for medium to deep skin', base)
# Maybelline Fit Me: shade-level SKUs (the shade range is public and long-standing)
FITME = ['110 Porcelain', '115 Ivory', '120 Classic Ivory', '125 Nude Beige', '128 Warm Nude', '130 Buff Beige', '220 Natural Beige', '228 Soft Tan', '230 Natural Buff', '235 Pure Beige', '240 Golden Beige',
         '310 Sun Beige', '312 Golden', '322 Warm Honey', '330 Toffee', '332 Golden Caramel', '334 Rich Tan', '355 Coconut', '356 Warm Coconut', '360 Mocha', '370 Deep Bronze', '375 Java']
for s in FITME:
    P('maybelline', f'Fit Me Matte + Poreless Foundation {s}', 'foundation', '30 ml', 'finish=matte; skin=normal,oily', FOUNDATION)
    P('maybelline', f'Fit Me Matte + Poreless Powder {s}', 'powder', '8.5 g', 'finish=matte; skin=normal,oily', POWDER)
for n, t, base in [('Fit Me Concealer', 'concealer', CONCEALER), ('Colossal Kajal', 'eyeliner', PENCIL), ('Lash Sensational Mascara', 'mascara', MASCARA), ('The Colossal Mascara', 'mascara', MASCARA),
                   ('SuperStay Matte Ink Liquid Lipstick', 'lipstick', MATTE_LIQUID), ('Color Sensational Lipstick', 'lipstick', LIPSTICK), ('Lifter Gloss', 'lip gloss', GLOSS), ('Instant Age Rewind Eraser Concealer', 'concealer', CONCEALER)]:
    P('maybelline', n, t, '', '', base)
for n, t, base in [('Pressed Powder', 'powder', POWDER), ('Liquid Foundation', 'foundation', FOUNDATION), ('Lipstick', 'lipstick', LIPSTICK), ('Eye Pencil', 'eyeliner', PENCIL), ('Brow Pencil', 'brow', BROW)]:
    P('black-opal', 'Black Opal True Color Liquid Foundation' if n == 'Liquid Foundation' else f'Black Opal {n}', t, '', 'note=Made for skin of colour', base)
for n, t, base in [('HD Pro Conceal', 'concealer', CONCEALER), ('Pro Prep HD Primer', 'primer', PRIMER), ('Pro Face HD Matte Foundation', 'foundation', FOUNDATION), ('Pro Setting HD Powder', 'powder', LOOSE_POWDER),
                   ('Shockwave Lip Liner', 'lipstick', PENCIL.replace('CI 77499', 'CI 77491, CI 15850')), ('Glazed Lip Paint', 'lip gloss', GLOSS), ('Shady Slim Brow Pencil', 'brow', BROW)]:
    P('la-girl', n, t, '', '', base)
for n, t, base in [('Lifeproof Foundation', 'foundation', FOUNDATION), ('Creme to Powder Foundation', 'foundation', POWDER), ('Matte Me Liquid Lipstick', 'lipstick', MATTE_LIQUID), ('Brow Styler', 'brow', BROW), ('Highlighting Palette', 'highlighter', HIGHLIGHT)]:
    P('sleek-makeup', n, t, '', '', base)
for n, t, base in [('Melu Matte Foundation', 'foundation', FOUNDATION), ('Feels Hollywood Liquid Lipstick', 'lipstick', MATTE_LIQUID), ('Eyeshadow Palette', 'eyeshadow', EYESHADOW), ('Translucent Powder', 'powder', LOOSE_POWDER)]:
    P('ruby-rose', n, t, '', '', base)
for n, t, base in [('The ONE Everlasting Foundation', 'foundation', FOUNDATION), ('The ONE Colour Unlimited Lipstick', 'lipstick', LIPSTICK), ('Giordani Gold Iconic Lipstick', 'lipstick', LIPSTICK),
                   ('Giordani Gold Eau de Parfum', 'fragrance', EDP), ('Milk & Honey Gold Hand & Body Cream', 'body lotion', mix(CREAM, 'Mel, Lac Powder')), ('Tender Care Protective Balm', 'balm', 'Petrolatum, Cera Alba, Prunus Amygdalus Dulcis Oil, Tocopheryl Acetate, Aroma'),
                   ('Love Nature Tea Tree Face Wash', 'cleanser', mix(CLEANSER, 'Melaleuca Alternifolia Leaf Oil')), ('Optimals Hydra Day Cream', 'moisturizer', FACE_CREAM)]:
    P('oriflame', n, t, '', '', base)
for n in ['Gel Nail Polish', 'Nail Glue', 'Lash Glue']:
    P('kiss-ny', f'Kiss {n}', 'nail polish' if 'Polish' in n else 'nail polish', '', '', NAIL if 'Polish' in n else 'Ethyl Cyanoacrylate, PMMA, Hydroquinone' if 'Nail' in n else 'Aqua, Acrylates Copolymer, Ammonium Acrylates Copolymer, Phenoxyethanol')

# ---------------------------------------------------------------- skincare from the market stalls (China) and the pharmacy
for n, extra, t in [('Vitamin C Brightening Face Serum', 'Ascorbic Acid, Niacinamide', 'serum'), ('Hyaluronic Acid Face Serum', 'Sodium Hyaluronate', 'serum'), ('Retinol Face Serum', 'Retinol', 'serum'),
                    ('Collagen Face Serum', 'Hydrolyzed Collagen', 'serum'), ('Niacinamide Face Serum', 'Niacinamide', 'serum'), ('Vitamin C Face Cream', 'Ascorbic Acid', 'moisturizer'),
                    ('Vitamin C Facial Cleanser', 'Ascorbic Acid', 'cleanser'), ('Vitamin C Day Cream', 'Ascorbic Acid', 'moisturizer'), ('Vitamin C Night Cream', 'Ascorbic Acid', 'moisturizer'),
                    ('Vitamin C Toner', 'Ascorbic Acid', 'toner'), ('Eye Cream (Vitamin C)', 'Ascorbic Acid, Caffeine', 'eye serum'), ('Whitening Fade Spots Serum', 'Niacinamide, Arbutin', 'serum'),
                    ('Aloe Vera Soothing Gel', 'Aloe Barbadensis Leaf Juice', 'moisturizer'), ('Sunscreen Cream SPF 60', 'Titanium Dioxide', 'sunscreen'), ('Peeling Gel', 'Carbomer, Cellulose', 'exfoliant')]:
    base = {'serum': SERUM, 'moisturizer': FACE_CREAM, 'cleanser': CLEANSER, 'toner': TONER, 'eye serum': SERUM, 'sunscreen': SUNSCREEN, 'exfoliant': 'Aqua, Glycerin, Carbomer, Triethanolamine, Cellulose, Phenoxyethanol'}[t]
    if n.startswith('Aloe'):
        base = GEL_ALOE
    P('dr-rashel', f'Dr. Rashel {n}', t, '', f'actives={extra}; note=Market product: check the pack for NAFDAC registration', mix(base, extra))
for n, extra, t in [('Aloe Vera 92% Soothing Gel', 'Aloe Barbadensis Leaf Juice', 'moisturizer'), ('Vitamin C Serum', 'Ascorbic Acid', 'serum'), ('Hyaluronic Acid Serum', 'Sodium Hyaluronate', 'serum'),
                    ('Charcoal Peel-Off Black Mask', 'Charcoal Powder, Polyvinyl Alcohol', 'mask'), ('Rice Raw Pulp Face Cream', 'Oryza Sativa Extract', 'moisturizer'), ('Centella Face Serum', 'Centella Asiatica Extract', 'serum'),
                    ('Snail Essence Face Cream', 'Snail Secretion Filtrate', 'moisturizer'), ('Blueberry Wonder Face Cream', 'Vaccinium Angustifolium Fruit Extract', 'moisturizer'), ('Images Facial Cleanser', 'Glycerin', 'cleanser'),
                    ('Vitamin C Sheet Mask', 'Ascorbic Acid', 'mask'), ('Pimple Clear Gel', 'Salicylic Acid, Melaleuca Alternifolia Leaf Oil', 'spot treatment')]:
    base = {'serum': SERUM, 'moisturizer': FACE_CREAM, 'cleanser': CLEANSER, 'mask': MASK, 'spot treatment': GEL_ALOE}[t]
    if n.startswith('Aloe'):
        base = GEL_ALOE
    P('bioaqua', f'Bioaqua {n}', t, '', f'actives={extra}; note=Market product: check the pack for NAFDAC registration', mix(base, extra))

# ---------------------------------------------------------------- baby
for n, t, base, extra in [('Baby Powder (Mild & Gentle)', 'baby', BABY_POWDER, ''), ('Baby Powder (Soft & Smooth)', 'baby', BABY_POWDER, 'Zinc Oxide'), ('Baby Lotion (Mild & Gentle)', 'baby', BABY_LOTION, ''),
                          ('Baby Oil', 'baby', BABY_OIL, ''), ('Baby Jelly', 'baby', JELLY, 'Parfum'), ('Baby Bath (Mild & Gentle)', 'baby', mix(HAND_WASH, 'PEG-80 Sorbitan Laurate'), ''),
                          ('Baby Soap (Mild & Gentle)', 'baby', SOAP, ''), ('Baby Soap (Soft & Smooth)', 'baby', SOAP, 'Glycerin'), ('Baby Wipes', 'baby', 'Aqua, Propylene Glycol, Aloe Barbadensis Leaf Juice, PEG-40 Hydrogenated Castor Oil, Phenoxyethanol, Parfum', ''),
                          ('Baby Cream', 'baby', BABY_LOTION, 'Zinc Oxide, Lanolin'), ('Baby Hair Pomade', 'baby', POMADE, '')]:
    P('cussons-baby', f'Cussons Baby {n}', t, '', 'skin=baby', mix(base, extra, at=1 if base in (BABY_POWDER, JELLY) else 3))
for n, base in [('Prickly Heat Powder (Original)', PRICKLY), ('Prickly Heat Powder (Cool)', mix(PRICKLY, 'Menthol'))]:
    P('cussons-baby', f'Cussons {n}', 'baby', '', 'skin=heat rash; caution=Not for babies under 2 (menthol, camphor)', base)
for n, base in [('Baby Oil', BABY_OIL), ('Baby Lotion', BABY_LOTION), ('Baby Powder', 'Zea Mays Starch, Tricalcium Phosphate, Parfum'), ('Baby Jelly', 'Petrolatum, Parfum'), ('Baby Soap', SOAP), ('Baby Top-to-Toe Wash', mix(HAND_WASH, 'PEG-80 Sorbitan Laurate'))]:
    P('johnsons', f"Johnson's {n}", 'baby', '', 'skin=baby', base)

# ---------------------------------------------------------------- men's grooming
for n, base, extra in [('Shaving Powder (Regular Strength, Blue)', DEPILATORY, ''), ('Shaving Powder (Extra Strength, Red)', DEPILATORY, ''), ('Shaving Powder (Gold, Fragranced)', DEPILATORY, ''),
                       ('Razorless Shaving Cream (Regular)', 'Aqua, Calcium Hydroxide, Cetearyl Alcohol, Calcium Thioglycolate, Paraffinum Liquidum, Sodium Lauryl Sulfate, Parfum', ''),
                       ('Razorless Shaving Cream (Extra Strength)', 'Aqua, Calcium Hydroxide, Cetearyl Alcohol, Calcium Thioglycolate, Paraffinum Liquidum, Sodium Lauryl Sulfate, Parfum', '')]:
    P('magic-shave', f'Magic {n}', 'shaving', '', 'caution=Depilatory: patch test, do not leave on longer than the box says, not for broken skin', base)
for n, base in [('Classic Shave Gel', SHAVE_GEL), ('Mach3 Sensitive Shave Gel', mix(SHAVE_GEL, 'Aloe Barbadensis Leaf Juice')), ('Aftershave Splash Cool Wave', AFTERSHAVE)]:
    P('gillette', n, 'shaving', '', '', base)
P('nivea-men', 'Men Protect & Care Aftershave Balm', 'shaving', '100 ml', 'skin=men; actives=Aloe vera, Panthenol', mix(FACE_CREAM, 'Aloe Barbadensis Leaf Juice, Panthenol'))
P('nivea-men', 'Men Deep Clean Face Wash', 'cleanser', '100 ml', 'skin=men,oily; actives=Charcoal', mix(CLEANSER, 'Charcoal Powder'))
P('nivea-men', 'Men Even Tone Body Lotion', 'body lotion', '400 ml', 'skin=men,uneven', mix(LOTION, 'Niacinamide'))

# ---------------------------------------------------------------- lip and nail extras sold everywhere
for f in ['Cherry', 'Strawberry', 'Original', 'Vanilla', 'Watermelon']:
    P('nivea', f'Lip Care {f}', 'lip balm', '4.8 g', 'lips=dry', mix(LIP_BALM, 'Aroma', allergens=SCENT['citrus'] if f != 'Original' else ''))

# ---------------------------------------------------------------- write
rows = [r for r in rows if r]
seen, out = set(), []
for r in rows:
    key = ' | '.join(r.split(' | ')[:2]).lower()
    if key in seen:
        continue
    seen.add(key)
    out.append(r)

header = '''/* ============================================================
   TOOLBOX — Cosmetics Database: what is on shelves in Nigeria

   Generated by scripts/build-nigeria-cosmetics.py: brands made in
   Nigeria and the international lines most sold there, each with an
   ingredient list. Lists marked ref=typical carry the product's key
   ingredients on its usual base formula, not a copy of one label;
   the pack in hand is the final word. market=Nigeria marks them.

   brand | product | type | launched | size | specs | ingredients (INCI)
   ============================================================ */

export const NIGERIA_BRAND_ROWS = `
'''
body = BRANDS.strip() + '\n`;\n\nexport const NIGERIA_ROWS = `\n' + '\n'.join(out) + '\n`;\n'
OUT.write_text(header + body)
print(f'{len(out)} products, {len([b for b in BRANDS.strip().splitlines()])} new brands → {OUT}')
