// What a product line on a (mostly Danish) receipt is, judged from its words. Pure:
// no database access. The classifier turns the resulting kind into one of the
// household's own categories.
//
// Danish names a thing in the last part of a compound: "kyllingebryst" is meat,
// "jordbærmarmelade" is jam and "æblejuice" is a drink, whatever they start with.
// So a term that ends a word counts for more than one that starts it, and the first
// product on the line counts for more than what follows "i", "med" or "til".

import { foldReceiptText } from './receiptText'

export interface ReceiptKind {
  /** Category name fragments, best first. */
  categories: string[]
  /** Subcategory names or name fragments, best first. */
  subcategories: string[]
}

export type KindKey = keyof typeof RECEIPT_KINDS

const HOUSEHOLD = ['shared household', 'food', 'grocer']
const SUPPLIES = ['shared household', 'household']
const CARE = ['shared household', 'personal care']
const CHILD = ['shared household', 'children', 'baby']
const PETS = ['shared household', 'pets']
const GIFT = ['shared household', 'leisure', 'gift']
const CLOTHES = ['shared household', 'clothing']

function kind(categories: string[], ...subcategories: string[]): ReceiptKind {
  return { categories, subcategories }
}

export const RECEIPT_KINDS = {
  dairy: kind(HOUSEHOLD, 'dairy', 'food'),
  bakery: kind(HOUSEHOLD, 'bread & bakery', 'bakery', 'food'),
  meat: kind(HOUSEHOLD, 'meat', 'food'),
  fish: kind(HOUSEHOLD, 'fish & seafood', 'fish', 'seafood', 'meat', 'food'),
  vegetables: kind(HOUSEHOLD, 'vegetables', 'food'),
  fruit: kind(HOUSEHOLD, 'fruit', 'vegetable', 'food'),
  pantry: kind(HOUSEHOLD, 'pantry', 'food'),
  condiments: kind(HOUSEHOLD, 'condiments', 'pantry', 'food'),
  breakfast: kind(HOUSEHOLD, 'breakfast', 'pantry', 'food'),
  frozen: kind(HOUSEHOLD, 'frozen', 'food'),
  snacks: kind(HOUSEHOLD, 'snacks', 'candy', 'food'),
  candy: kind(HOUSEHOLD, 'candy', 'snacks', 'food'),
  soda: kind(HOUSEHOLD, 'soda', 'drinks', 'food'),
  drinks: kind(HOUSEHOLD, 'drinks', 'soda', 'food'),
  coffee: kind(HOUSEHOLD, 'coffee & tea', 'coffee', 'tea', 'food'),
  beer: kind(HOUSEHOLD, 'beer', 'alcohol'),
  wine: kind(HOUSEHOLD, 'wine', 'alcohol'),
  alcohol: kind(HOUSEHOLD, 'alcohol'),
  deposit: kind(HOUSEHOLD, 'bottle deposit', 'drinks', 'food'),
  groceries: kind(HOUSEHOLD, 'groceries', 'food'),
  paper: kind(SUPPLIES, 'paper goods', 'paper', 'household supplies'),
  cleaning: kind(SUPPLIES, 'cleaning', 'household supplies'),
  laundry: kind(SUPPLIES, 'laundry', 'cleaning', 'household supplies'),
  kitchen: kind(SUPPLIES, 'kitchen supplies', 'household supplies'),
  bags: kind(SUPPLIES, 'bags & foil', 'household supplies'),
  batteries: kind(SUPPLIES, 'batteries', 'household supplies'),
  bulbs: kind(SUPPLIES, 'light bulbs', 'household supplies'),
  goods: kind(SUPPLIES, 'household goods', 'household supplies'),
  hygiene: kind(CARE, 'hygiene', 'personal care'),
  hair: kind(CARE, 'hair care', 'personal care'),
  skin: kind(CARE, 'skin care', 'personal care'),
  dental: kind(CARE, 'dental', 'personal care'),
  shaving: kind(CARE, 'shaving', 'personal care'),
  deodorant: kind(CARE, 'deodorant', 'personal care'),
  cosmetics: kind(CARE, 'cosmetics', 'personal care'),
  care: kind(CARE, 'personal care'),
  pharmacy: kind(['shared household', 'healthcare'], 'pharmacy', 'medicine'),
  diapers: kind(CHILD, 'diapers', 'baby care'),
  babycare: kind(CHILD, 'baby care'),
  babyfood: kind(CHILD, 'baby food'),
  toys: kind(CHILD, 'toys'),
  petfood: kind(PETS, 'pet food', 'food'),
  petsupplies: kind(PETS, 'pet supplies', 'supplies'),
  clothing: kind(CLOTHES, 'clothing'),
  shoes: kind(CLOTHES, 'shoes', 'clothing'),
  books: kind(GIFT, 'books', 'gifts'),
  flowers: kind(GIFT, 'flowers', 'gifts'),
  gifts: kind(GIFT, 'gifts'),
  fuel: kind(['transport'], 'fuel'),
  transit: kind(['transport'], 'public'),
  parking: kind(['transport'], 'parking'),
  taxi: kind(['transport'], 'taxi'),
  transport: kind(['transport']),
  dining: kind(['dining', 'restaurant', 'food & groceries', 'food'], 'food'),
  streaming: kind(['subscription'], 'streaming'),
  software: kind(['subscription'], 'software'),
} satisfies Record<string, ReceiptKind>

// Words for each kind, separated by commas. Marks:
//   word    matches the whole word, the end of a compound or, weaker, its start
//   =word   only the whole word (short or ambiguous words)
//   word*   a start of a compound that decides what it is ("hundekiks" is pet food)
//   ~word   a weak word that any other product word beats: brands, and heads that
//           say little on their own ("torskefilet" is fish because of "torsk")
// Two or more words are a phrase and beat single words.
const TERMS: Array<[KindKey, string]> = [
  ['dairy', `grana padano, padano, æggekage, mælk, letmælk, minimælk, sødmælk, skummetmælk, kærnemælk, jerseymælk, laktosefri, yoghurt, yogurt, skyr, fløde, piskefløde,
    madlavningsfløde, creme fraiche, cremefraiche, fraiche, ost, skæreost, smøreost, rejeost, skinkeost, flødeost, hytteost, feta, salatost, mozzarella, mozarella,
    parmesan, parmigiano, parmigiano reggiano, brie, camembert, danbo, havarti, cheddar, gouda, emmentaler, manchego, halloumi, mascarpone, ricotta,
    burrata, danablu, gorgonzola, blåskimmel, smør, smørbar, margarine, plantemargarine, bagemargarine, koldskål, ymer, tykmælk, a38, ylette, kvark, skummet,
    havredrik, sojadrik, mandeldrik, risdrik, plantedrik, æg, skrabeæg, frilandsæg, burhøns, milk, cheese, butter, egg, =eggs,
    ~arla, ~lurpak, ~kærgården, ~klovborg, ~riberhus, ~castello, ~philadelphia, ~buko, ~cheasy, ~thise, ~cultura, ~bakkedal, ~mammen, ~oatly, ~alpro, ~lærkevang, ~mellemlagret,
    ~lagret, ~naturmælk, ~cocio, ~aura, ~galbani, ~apetina`],
  ['bakery', `klejner, småkager, peberkager, brød, rugbrød, franskbrød, toastbrød, hvedebrød, pitabrød, knækbrød, surdejsbrød, hotdogbrød, pølsebrød, burgerbrød, landbrød, flutes, baguette, toast,
    boller, =bolle, burgerboller, rundstykker, rundstykke, birkes, tebirkes, croissant, ciabatta, focaccia, wrap, wraps, tortilla, tortillas, wienerbrød,
    snegl, kanelsnegl, kanelsnurre, snurre, spandauer, basse, fastelavnsbolle, bagel, muffin, muffins, brownie, æbleskiver, lagkagebunde, kage, romkugle, donut, bread, bakery,
    ~levebrød, ~kohberg, ~schulstad, ~lantmännen, ~wasa, ~hatting, ~bund`],
  ['meat', `flæskeæggekage, underlår, overlår, køller, kølle, lammekølle, charcuteri, bresaola, tapas, kød, oksekød, svinekød, kalvekød, lammekød, okse, oksefars, kalvefars, svinefars, grisefars, fars, gris, =kalv, lam, =svin, svine, kylling, kyllingebryst, kyllingelår, kyllingefilet,
    inderfilet, brystfilet, kalkun, =and, andebryst, andelår, gås, bøf, bøffer, hakkebøf, hakkebøffer, steak, entrecote, culotte, mørbrad, cuvette, filet mignon, tournedos, spidsbryst,
    tykstegsfilet, ribeye, flæsk, flæskesteg, ribbensteg, stegeflæsk, steg, kamsteg, nakkefilet, kotelet, koteletter, schnitzel, spareribs, pulled pork, medister, medisterpølse, bacon, baconstern,
    pølse, pølser, grillpølser, wienerpølser, ringriderpølse, wiener, frankfurter, cocktailpølser, spegepølse, oksespegepøl, spegepøl, rullepølse, salami, chorizo, pepperoni, skinke, parmaskinke, serrano, prosciutto,
    hamburgerryg, røget filet, roastbeef, saltkød, sprængt, leverpostej, postej, madpakkepostej, pålæg, kødpålæg, paté, pastrami, frikadelle, frikadeller, minifrikadeller, kødboller, melboller, karbonader,
    biksemad, kebab, gyros, nuggets, chicken, beef, pork, meat, ham, sausage,
    ~filet, ~strimler, ~tulip, ~stryhns, ~gøl, ~steff, ~mørt, ~danpo, ~rose, ~3 stjernet, ~den grønne slagter`],
  ['fish', `fisk, fiskefilet, fiskefrikadeller, laks, laksefilet, røget laks, torsk, torskefilet, torskerogn, rødspætte, rødspættefilet, sej, sejfilet, kuller, helt, ørred, hellefisk, tun, tunfisk, makrel, sild,
    marinerede sild, karrysild, ansjoser, sardiner, brisling, rogn, stenbiderrogn, kaviar, reje, rejer, hummer, jomfruhummer, krabbe, krabbesticks, muslinger, blåmuslinger, østers, blæksprutte, sushi, fish, salmon, tuna, shrimp`],
  ['vegetables', `glaskål, bønner grønne, grønne bønner, spidspeber, rød spidspeber, agurk, agurker, snackagurk, tomat, tomater, cherrytomater, peber frugt, peberfrugt, snackpeber, rød peber, gul peber, grøn peber, gulerod, gulerødder, kartoffel, kartofler, bagekartofler, søde kartofler,
    løg, rødløg, hvidløg, forårsløg, skalotteløg, zittauerløg, porre, porrer, kål, hvidkål, rødkål, blomkål, spidskål, grønkål, rosenkål, savojkål, kinakål, pak choi, palmekål, kålrabi, broccoli, bimi, salat, icebergsalat, iceberg, romainesalat, romaine,
    hjertesalat, feldsalat, salatblanding, rucola, spinat, babyspinat, squash, courgette, aubergine, asparges, champignon, champignoner, svampe, portobello, avocado, ærter, sukkerærter, bønnespirer, haricots verts, haricot,
    majskolbe, majskolber, radise, radiser, selleri, bladselleri, knoldselleri, pastinak, persillerod, rødbede, rødbeder, jordskokker, græskar, hokkaido, fennikel, artiskok, ingefær, chili, jalapeno, persille,
    purløg, basilikum, koriander, dild, mynte, timian, rosmarin, krydderurter, grøntsager, grøntsag, suppeurter, suppevisk, grønt, vegetable, vegetables, carrot, potato, tomato, salad, onion, lettuce`],
  ['fruit', `pomelo, satsuma, satsumas, bærmix, banan, bananer, æble, æbler, pære, pærer, appelsin, appelsiner, citron, citroner, lime, limes, clementin, clementiner, mandarin, mandariner, grapefrugt, jordbær, blåbær, hindbær, brombær, solbær, ribs, stikkelsbær, kirsebær, skovbær,
    vindrue, vindruer, druer, melon, vandmelon, honningmelon, galiamelon, mango, ananas, kiwi, fersken, ferskner, nektarin, nektariner, abrikos, abrikoser, blomme, blommer, granatæble, passionsfrugt, papaya, dadler, figner, rosiner, svesker, frugt,
    fruit, apple, apples, banana, bananas, orange, oranges, grapes, ~pink lady, ~conference`],
  ['pantry', `cocosmælk, kokosfløde, farin, tortellini, ravioli, fajita, hybenpulver, ris, jasminris, basmati, basmatiris, grødris, risotto, pasta, spaghetti, penne, fusilli, fettuccine, tagliatelle, makaroni, lasagne, lasagneplader, gnocchi, nudler, couscous, bulgur, quinoa, perlebyg, perlespelt, mel, hvedemel, rugmel, speltmel,
    durum, sukker, rørsukker, flormelis, perlesukker, vaniljesukker, vanillesukker, stødt melis, sirup, salt, havsalt, urtesalt, peber, sort peber, peberkorn, krydderi, krydderier, krydderiblanding, paprika, karry, kanel, spidskommen, gurkemeje, kardemomme,
    oregano, muskat, nelliker, olie, rapsolie, solsikkeolie, olivenolie, kokosolie, madolie, eddike, balsamico, hakkede tomater, flåede tomater, tomater hakkede, tomatpure, tomatkoncentrat, passata, bønner, kidneybønner, sorte bønner, hvide bønner, kikærter, linser, hummus, tahin,
    majs, bouillon, fond, suppe, kokosmælk, gær, tørgær, bagepulver, natron, husblas, budding, vaniljestang, maizena, rasp, croutoner, taco, tacoskaller, oliven, soltørrede tomater, kapers, kerner, solsikkekerner, græskarkerner, hørfrø, chiafrø, sesam, kakaopulver, tofu, falafel, atamon,
    rice, flour, sugar, ~knorr, ~barilla, ~mutti, ~santa maria, ~grød`],
  ['condiments', `ketchup, mayonnaise, mayo, remoulade, sennep, dressing, pesto, salsa, sauce, sovs, pastasauce, tomatsauce, chilisauce, chili sauce, sweet chili, sojasauce, soja, soya, sriracha, tabasco, bearnaise, bearnaisesauce, hollandaise, aioli, tzatziki, guacamole, tapenade, relish, barbecue, bbq sauce,
    chutney, marmelade, syltetøj, gele, honning, nutella, peanutbutter, peanut butter, jordnøddesmør, agurkesalat, syltede agurker, syltede rødløg, asier, cornichoner, drueagurker, rødkål glas, ristede løg, =k salat, ~heinz, ~hellmanns, ~bähncke, ~graasten`],
  ['breakfast', `havregrød, weetos, havregryn, müsli, mysli, granola, cornflakes, corn flakes, guldkorn, guld korn, cheerios, rugfras, havrefras, havreringe, morgenmad, morgenmadsprodukt, fras, cereal, ymerdrys, ~kelloggs, ~ota, ~nestle, ~weetabix`],
  ['frozen', `calzone, filur, frost*, frosne*, frossen*, frossent*, =frost, =frosne, =frossen, =frossent, pizza, pizzaer, pommes frites, pommes, fritter, fiskepinde, isterninger, forårsruller, is, =isen, flødeis, vaniljeis, chokoladeis, ispinde, isvafler, isvafler vanilje, islagkage, sorbet, ~ristorante, ~dr oetker, ~hansen is, ~hjem is, ~premier is, ~magnum, ~ben jerrys, ~astronaut`],
  ['snacks', `havsaltchips, sea salt, stænger, sesamstænger, chips, popcorn, nødder, cashewnødder, valnødder, hasselnødder, peanut, peanuts, jordnødder, mandler, pistacie, pistacienødder, saltstænger, kiks, digestive, saltkiks, kringler, flæskesvær, nachos, nacho, franske kartofler, snack, snacks, snackmix, snack mix, dip, dipmix, bar, proteinbar, müslibar, myslibar,
    crackers, riskiks, majskiks, trail mix, tortilla chips, ~kims, ~doritos, ~pringles, ~estrella, ~tuc, ~corny, ~oreo, ~studenterhavre`],
  ['candy', `matadormix, skrubtudse, skrubtudsemix, skum, slik, blandselv, bland selv, bland selv slik, chokolade, mælkechokolade, choko, chokoladebar, pladechokolade, lakrids, lakridskonfekt, vingummi, vingummibamser, karamel, karameller, bolsjer, bolcher, tyggegummi, skumfiduser, skumbananer, skumslik, flødeboller, flødebolle, konfekt, marcipan, nougat,
    slikkepind, dragé, pastiller, mælkesnitte, julekalender slik, candy, sweets, chocolate, ~haribo, ~matador mix, ~toms, ~marabou, ~ritter, ~ritter sport, ~malaco, ~bon bon, ~snickers, ~twix, ~bounty, ~kitkat, ~kinder, ~katjes, ~lindt, ~anthon berg, ~stimorol, ~daim, ~smarties, ~guldbarre, ~skildpadde, ~gajol, ~ga jol, ~läkerol, ~milka`],
  ['soda', `cola, coca cola, sodavand, pepsi, fanta, sprite, tonic, tonicwater, ginger ale, ginger beer, soda, faxe kondi, faxekondi, squash sodavand, ~schweppes, ~harboe, ~7up, ~jolly, ~somersby, ~nikoline, ~tuborg squash, ~max`],
  ['drinks', `capri sun, biosa, vand, danskvand, kildevand, mineralvand, juice, æblejuice, appelsinjuice, saft, hyldeblomst, hyldeblomstsaft, solbærsaft, most, æblemost, lemonade, smoothie, energidrik, energy, proteindrik, iste, ice tea, kakaomælk, kakaodrik, kakao, kakaoskummetmælk, kombucha, sportsdrik, =shot, ingefærshot, water,
    ~red bull, ~monster, ~ramløsa, ~egekilde, ~rynkeby, ~innocent, ~froosh, ~cult, ~booster, ~matilde, ~fun light, ~tropicana, ~aqua dor`],
  ['coffee', `kaffepuder, kaffepude, krydderte, earl grey, bryg selv kaffe, kaffe, filterkaffe, instantkaffe, kaffebønner, kaffekapsler, espresso, cappuccino, latte, =te, =tea, tebreve, grøn te, urtete, kamillete, chai, coffee, kaffefiltre, ~nespresso, ~merrild, ~gevalia, ~nescafe, ~lavazza, ~bki, ~peter larsen, ~pickwick, ~lipton, ~twinings, ~senseo, ~dolce gusto, ~karat`],
  ['beer', `øl, pilsner, =ipa, juleøl, fadøl, hvedeøl, porter, stout, lager, julebryg, påskebryg, bajer, bryg, beer, ~tuborg, ~carlsberg, ~royal, ~heineken, ~corona, ~grimbergen, ~jacobsen, ~albani, ~odense classic, ~grøn tuborg, ~tuborg classic, ~kronenbourg, ~mikkeller, ~staropramen, ~erdinger, ~hof`],
  ['wine', `hermitage, vin, rødvin, hvidvin, rosevin, rosé, portvin, =port, mousserende, champagne, cava, prosecco, cremant, asti, amarone, rioja, ripasso, chianti, merlot, chardonnay, shiraz, syrah, malbec, zinfandel, primitivo, cabernet, sauvignon, riesling, pinot, pinot grigio, pinot noir, tempranillo, bordeaux, beaujolais, valpolicella, gløgg, hedvin, wine`],
  ['alcohol', `vodka, =gin, =rom, =rum, whisky, whiskey, snaps, akvavit, likør, cognac, brandy, tequila, bitter, spiritus, gammel dansk, aperol, campari, vermouth, breezer, shots, alcohol, cider, ~baileys, ~smirnoff, ~bacardi, ~absolut, ~jägermeister, ~fernet, ~fisk shot, ~arnbitter, ~aalborg, ~ga jol shot, ~gordons`],
  ['deposit', `pant, flaskepant, dåsepant, pantretur, flaskeretur, returpant, pant retur, retur pant, pant a, pant b, pant c, emballageretur`],
  ['paper', `toiletpapir, toilet papir, toiletrulle, toilet, køkkenrulle, køkkenruller, køkken rulle, serviet, servietter, lommetørklæde, lommetørklæder, papirlommetørklæder, papirhåndklæder, kleenex, ~lambi, ~lotus`],
  ['cleaning', `støvklude, støvklud, klude, klud, salmiakspiritus, salmiak spiritus, husholdningssprit, opvask, opvaskemiddel, opvasketabs, opvasketabletter, opvaskebalje, håndopvask, maskinopvask, afspænding, afspændingsmiddel, rengøring, rengøringsmiddel, rengøringsspray, universalrengøring, universalrens, rens, toiletrens, wc rens, wc blok, wc, ovnrens, afløbsrens, glasrens, vinduesrens, afkalker, klorin, klor, skuresvamp, skuresvampe,
    karklud, karklude, gulvklud, mikrofiberklud, brun sæbe, sæbespåner, desinfektion, luftfrisker, moppe, detergent, cleaner, ~rodalon, ~ajax, ~finish, ~fairy, ~neophos, ~somat, ~cif, ~domestos, ~vanish, ~cillit, ~dreft`],
  ['laundry', `vaskemiddel, vaskepulver, vaskekapsler, vasketabs, vask, tøjvask, skyllemiddel, uldvask, pletfjerner, colorvask, laundry, ~ariel, ~omo, ~neutral, ~persil, ~bio tex, ~biotex, ~comfort, ~lenor, ~color`],
  ['kitchen', `grillspyd, træspyd, bagepapir, madpapir, muffinforme, grillbakke, grillkul, briketter, optændingsblokke, opvaskebørste, engangsservice, paptallerkener, papkrus, sugerør, tandstikker, foodcontainer`],
  ['bags', `frysepose, fryseposer, affaldspose, affaldsposer, affaldssæk, affaldssække, klare affaldssakke, skraldepose, skraldeposer, bærepose, bæreposer, poser, pose, plastpose, madpakkeposer, brødposer, isterningeposer, stanniol, sølvpapir, folie, alufolie, husholdningsfilm, stavfilm, vitawrap, papirspose, net pose`],
  ['batteries', `batteri, batterier, knapcelle, ~duracell, ~varta, ~energizer`],
  ['bulbs', `kronepære, led krone, led pære, elpære, elpærer, lyspære, halogenpære, led spot, =e27, =e14, =gu10, sparepære`],
  ['goods', `stearinlys, fyrfadslys, bloklys, kertelys, lys, lampeolie, tændstikker, lighter, blyant, kuglepen, tape, lim, tallerken, vandglas, krus, kasserolle, pande, viskestykke, håndklæde, sengetøj, pude, vase, plantepotte, jord, muld, pottemuld, gødning, soft loop bag`],
  ['hygiene', `showercreme, shower creme, sæbe, håndsæbe, =bind, trusseindlæg, tampon, tamponer, vatpind, vatpinde, vatrondel, vatrondeller, =vat, shower gel, showergel, shower, duschgel, bodyshampoo, bodywash, badesæbe, brusebad, kondomer, håndsprit, intimvask, soap, ~libresse, ~always, ~tampax, ~o b, ~sanex, ~palmolive, ~dove, ~axe, ~simple`],
  ['hair', `hårgele, hår gele, shampoo, tørshampoo, hårshampoo, balsam, hårbalsam, conditioner, hårkur, hårfarve, hårspray, hårlak, hårvoks, hårelastik, hårelastikker, hårbørste, ~head shoulders, ~elvital, ~pantene, ~schwarzkopf, ~wella`],
  ['skin', `creme, hudcreme, dagcreme, natcreme, ansigtscreme, håndcreme, fodcreme, fugtighedscreme, bodylotion, lotion, bodylotion, læbepomade, læbebalsam, solcreme, aftersun, solspray, spf, renseservietter, skintonic, ansigtsmaske, ~nivea, ~cerave, ~eucerin, ~decubal, ~vaseline, ~australian gold, ~labello, ~locobase, ~derma`],
  ['dental', `tandpasta, tandbørste, tandbørster, tandbørstehoveder, tandtråd, mundskyl, mundvand, tandstikkere gum, ~zendium, ~colgate, ~oral b, ~sensodyne, ~jordan, ~listerine, ~tepe, ~aquafresh`],
  ['shaving', `barber*, barberblade, barberskum, barbergel, barberskraber, skraber, skrabere, aftershave, after shave, ~gillette, ~wilkinson, ~venus`],
  ['deodorant', `deodorant, =deo, deospray, deostick, deo roll, roll on, antiperspirant, ~rexona`],
  ['cosmetics', `mascara, foundation, læbestift, lipgloss, eyeliner, øjenskygge, øjenbryn, concealer, neglelak, neglelakfjerner, makeup, make up, makeupfjerner, parfume, pudder, ~maybelline, ~loreal, ~gosh, ~rimmel, ~nilens jord, ~essie`],
  ['pharmacy', `brusetabletter, treo, panodil, ipren, pamol, ibuprofen, paracetamol, næsespray, hostesaft, halspastiller, vitamin, vitaminer, vitaminpiller, multivitamin, d vitamin, c vitamin, omega 3, fiskeolie, magnesium, plaster, plastre, gaze, forbinding, termometer, allergi, allergitabletter, smertestillende, medicin, nikotintyggegummi, probiotika, ~strepsils, ~nicorette, ~compeed, ~kodimagnyl, ~otrivin, ~zymelin, ~gaviscon, ~imodium, ~voltaren`],
  ['diapers', `ble, bleer, buksebleer, baby dry, natbleer, ~libero, ~pampers, ~bambo`],
  ['babycare', `vådserviet, vådservietter, sut, sutter, sutteflaske, babyolie, babycreme, zinksalve, babysæbe`],
  ['babyfood', `babymad, babygrød, modermælkserstatning, børnegrød, ~hipp, ~semper, ~ella s kitchen, ~nan pro`],
  ['toys', `legetøj, lego, puslespil, dukke, brætspil, spillekort, ~bamse, ~playmobil, ~barbie, ~hot wheels, toy, doll`],
  ['petfood', `hunde*, katte*, hundemad, kattemad, hundefoder, kattefoder, hundekiks, foder, fuglefoder, vådfoder, tørfoder, ~whiskas, ~pedigree, ~dentastix, ~friskies, ~sheba, ~purina, ~royal canin`],
  ['petsupplies', `kattegrus, kattebakke, hundeposer, hundelegetøj, hundesnor, godbidder, tyggeben, kradsetræ`],
  ['clothing', `strømpe, strømper, sokker, trusser, boxershorts, undertøj, =bh, t shirt, tshirt, bluse, skjorte, bukser, jeans, shorts, kjole, nederdel, jakke, frakke, sweater, hættetrøje, trøje, cardigan, pyjamas, nattøj, tights, leggings, strømpebukser, handsker, vanter, hue, halstørklæde, badetøj, bikini, regntøj`],
  ['shoes', `sko, støvler, sandaler, sneakers, hjemmesko, futter, gummistøvler`],
  ['books', `=bog, bøger, kogebog, pocketbog, ugeblad, magasin, avis`],
  ['flowers', `julestjerne, blomst, blomster, blomsterbuket, buket, tulipan, tulipaner, roser, orkide, orkidé, krans, juledekoration, liljer, solsikker, krysantemum, stedmoder, hyacint`],
  ['gifts', `gave, gavekort, gavepapir, gavepose, lykønskningskort, postkort, fødselsdagskort, julekort, gavebånd`],
  ['fuel', `benzin, blyfri, diesel, brændstof, oktan, blyfri 95, el opladning, opladning, ladning, fuel, petrol, =gas, adblue, kwh, ~milesplus, ~miles 95`],
  ['transit', `=bus, busbillet, togbillet, tog, metro, metrobillet, rejsekort, klippekort, =billet, periodekort, pendlerkort, færge, train`],
  ['parking', `parkering, parkeringsbillet, parkeringssum, p billet, p plads, parking, garage`],
  ['taxi', `taxa, taxi, taxameter, uber`],
  ['transport', `bilvask, sprinklervæske, kølervæske, motorolie, vinduesvisker, viskerblade, dæk, dækskifte, brobizz, brotakst, storebæltsbroen, storebaeltsbroen, storebælt, broafgift`],
  ['dining', `restaurant, menu, frokostbuffet, brunch, smørrebrød, fransk hotdog, hotdog, burger, takeaway, take away, drikkepenge, flat white, cortado, kuvert, dagens ret, buffet`],
  ['streaming', `netflix, spotify, hbo max, disney plus, viaplay, tv2 play`],
  ['software', `icloud, google one, google play, app store, microsoft 365, adobe`],
]

/** Words after these describe the product rather than name it: "makrel i tomat". */
const LINK_WORDS = new Set(['i', 'med', 'm', 'til', 'uden', 'u', 'af', 'på', 'fra', 'for', 'with', 'in', 'of'])

/** Raw ingredients lose to what was made of them, whichever comes first: "hindbær skyr". */
const INGREDIENT_KINDS = new Set<KindKey>(['vegetables', 'fruit'])

const ENDINGS = ['', 'e', 'r', 's', 'en', 'et', 'er', 'ne', 'erne']

interface Term {
  key: string
  words: string[]
  kind: KindKey
  mode: 'normal' | 'exact' | 'prefix'
  weak: boolean
}

/** Folds the ways OCR and shops write æ, ø and å, and digits read for letters. */
export function receiptSoundKey(word: string): string {
  return foldReceiptText(word)
    .replace(/æ|ae/g, 'a')
    .replace(/ø|oe|@/g, 'o')
    .replace(/å|aa/g, 'a')
    .replace(/0/g, 'o')
    .replace(/[1|!]/g, 'l')
    .replace(/5/g, 's')
    .replace(/8/g, 'b')
}

const singles = new Map<string, Term>()
const phrases: Term[] = []
// Whole words by sound key, for misread letters. Only words long enough to be safe.
const bySound = new Map<string, Term>()

for (const [kindKey, list] of TERMS) {
  for (const raw of list.split(',')) {
    let text = foldReceiptText(raw.trim())
    if (!text) continue
    const weak = text.startsWith('~')
    if (weak) text = text.slice(1)
    const exact = text.startsWith('=')
    if (exact) text = text.slice(1)
    const prefix = text.endsWith('*')
    if (prefix) text = text.slice(0, -1)
    const words = text.split(/\s+/)
    const term: Term = { key: text, words, kind: kindKey, weak, mode: prefix ? 'prefix' : exact || text.length <= 2 ? 'exact' : 'normal' }
    if (words.length > 1) {
      phrases.push(term)
      continue
    }
    const mapKey = prefix ? `${text}*` : text
    if (!singles.has(mapKey)) singles.set(mapKey, term)
    const sound = receiptSoundKey(text)
    if (!prefix && text.length >= 4 && !bySound.has(sound)) bySound.set(sound, term)
  }
}
const compoundSounds = new Map([...bySound].filter(([, term]) => term.mode === 'normal'))
const longTerms = [...singles.values()].filter((term) => term.mode === 'normal' && term.key.length >= 6)

/** Words written for the same sound key, e.g. "maelk" and "mælk". */
function wholeWordTerm(word: string): Term | undefined {
  const direct = singles.get(word)
  if (direct && direct.mode !== 'prefix') return direct
  return word.length >= 4 ? bySound.get(receiptSoundKey(word)) : undefined
}

/** Whether the vocabulary knows the word itself, so it isn't a misreading of another. */
export function isKnownProductWord(word: string): boolean {
  return Boolean(wholeWordTerm(word))
}

interface Match { kind: KindKey; score: number; certain: boolean }

type Offer = (term: Term, base: number, certain?: boolean) => void

function matchCompound(word: string, lookup: ReadonlyMap<string, Term>, offer: Offer) {
  for (let cut = 1; cut < word.length - 1; cut += 1) {
    // The end of a compound names the thing, also with a plural ending
    const tail = word.slice(cut)
    for (const ending of ENDINGS) {
      if (!tail.endsWith(ending)) continue
      const head = lookup.get(ending ? tail.slice(0, -ending.length) : tail)
      if (head?.mode === 'normal' && head.key.length >= 3 && cut >= 2) offer(head, ending && head.key.length < 4 ? 60 : 82)
    }
    // The start says what it's made of or for; receipts also cut words short
    const start = word.slice(0, word.length - cut)
    const decider = lookup.get(`${start}*`)
    if (decider) offer(decider, 115)
    const modifier = lookup.get(start)
    if (modifier?.mode === 'normal' && modifier.key.length >= 4) offer(modifier, 46)
  }
}

function matchWord(word: string): Match | null {
  let best: Match | null = null
  const offer: Offer = (term, base, certain = true) => {
    const score = base + Math.min(term.key.length, 14) - (term.weak ? 45 : 0) - (INGREDIENT_KINDS.has(term.kind) ? 18 : 0)
    if (!best || score > best.score) best = { kind: term.kind, score, certain }
  }

  const whole = wholeWordTerm(word)
  if (whole) offer(whole, 100)
  // A word that is itself a product isn't a compound of others ("lime" isn't glue)
  if (whole && !whole.weak) return best
  for (const ending of ENDINGS.slice(1)) {
    if (!word.endsWith(ending)) continue
    const stem = singles.get(word.slice(0, -ending.length))
    if (stem?.mode === 'normal' && stem.key.length >= 3) offer(stem, 96)
  }

  // Also as it sounds, for tills and OCR that write "rugbrod"
  for (const [text, lookup] of [[word, singles], [receiptSoundKey(word), compoundSounds]] as const) {
    matchCompound(text, lookup, offer)
  }
  if (best) return best

  // Nothing fits as written: allow a misread letter or two in a longer word, and
  // words the till cut off ("kyllingebr")
  if (word.length < 5) return null
  const sound = receiptSoundKey(word)
  for (const term of longTerms) {
    const target = receiptSoundKey(term.key)
    if (word.length >= 6 && target.startsWith(sound)) offer(term, 60, false)
    else if (withinEdits(sound, target, target.length >= 10 ? 2 : 1)) offer(term, 70, false)
  }
  return best
}

/**
 * The kind of product a normalized label names, or null. `certain` is false when it
 * rests on a guess: a brand alone, a misread word or only the start of a compound.
 */
export function classifyReceiptLabel(label: string): { kind: KindKey; certain: boolean } | null {
  const words = foldReceiptText(label).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.length === 0) return null

  let best: Match | null = null
  const offer = (match: Match) => {
    if (!best || match.score > best.score) best = match
  }

  for (const phrase of phrases) {
    const at = phraseAt(words, phrase.words)
    if (at < 0) continue
    offer({ kind: phrase.kind, score: (phrase.weak ? 85 : 130) + phrase.key.length - at * 3, certain: true })
  }

  let afterLink = false
  words.forEach((word, index) => {
    if (LINK_WORDS.has(word) && index > 0) {
      afterLink = true
      return
    }
    const match = matchWord(word)
    if (match) offer({ ...match, score: match.score - index * 6 - (afterLink ? 50 : 0) })
  })

  const found = best as Match | null
  return found ? { kind: found.kind, certain: found.certain && found.score >= 50 } : null
}

function phraseAt(words: string[], phrase: string[]): number {
  for (let index = 0; index + phrase.length <= words.length; index += 1) {
    if (phrase.every((part, offset) => {
      const word = words[index + offset]
      return word === part || (part.length >= 4 && receiptSoundKey(word) === receiptSoundKey(part))
    })) return index
  }
  return -1
}

/** Whether two strings are at most `limit` single-letter edits apart. */
export function withinEdits(a: string, b: string, limit: number): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > limit) return false
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    let lowest = i
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      lowest = Math.min(lowest, current[j])
    }
    if (lowest > limit) return false
    previous = current
  }
  return previous[b.length] <= limit
}
