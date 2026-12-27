import type { Track } from '../types/music';

export type TrackLanguage =
  | 'hindi'
  | 'english'
  | 'punjabi'
  | 'tamil'
  | 'haryanvi'
  | 'bhojpuri'
  | 'k-pop'
  | 'other';

export type TrackEra = '90s' | '2000s' | '2010s' | 'latest' | 'unknown';
export type TrackEnergy = 'low' | 'mid' | 'high';

export interface TrackVibe {
  language: TrackLanguage;
  era: TrackEra;
  parentGenre: string;
  subGenre: string;
  moods: string[]; // multi-tag from MOOD_AND_ACTIVITY_TAGS
  energy: TrackEnergy;
  isDevotional: boolean;
}

export const MOOD_AND_ACTIVITY_TAGS = [
  'trending',
  'sleep',
  'love',
  'mood',
  'party',
  'devotional',
  'decades',
  'dance',
  'student',
  'chill',
  'gaming',
  'workout',
  'instrumental',
] as const;

export type MoodAndActivityTag = (typeof MOOD_AND_ACTIVITY_TAGS)[number];

export interface GenreTaxonomyNode {
  parentGenre: string;
  subGenre: string;
  languages: Array<TrackLanguage | 'any'>;
  energy: TrackEnergy;
  moods: MoodAndActivityTag[];
  regex: RegExp;
}

/**
 * Complete parent -> sub-genre taxonomy mapping for Luma's Vibe Vector engine.
 */
export const PARENT_SUBGENRE_MAP: Record<string, string[]> = {
  pop: [
    'dance-pop',
    'synth-pop',
    'electropop',
    'indie pop',
    'bedroom pop',
    'hyperpop',
    'art pop',
    'k-pop',
    'j-pop',
    'c-pop',
    'indian pop',
    'filmi',
  ],
  rock: [
    'classic rock',
    'alternative rock',
    'indie rock',
    'punk rock',
    'pop punk',
    'post-punk',
    'grunge',
    'psychedelic rock',
    'progressive rock',
    'shoegaze',
    'garage rock',
  ],
  metal: [
    'heavy metal',
    'thrash metal',
    'death metal',
    'black metal',
    'nu metal',
    'metalcore',
    'doom metal',
    'symphonic metal',
  ],
  hipHop: [
    'boom bap',
    'trap',
    'drill',
    'gangsta rap',
    'alternative rap',
    'lo-fi hip-hop',
    'grime',
    'cloud rap',
    'jazz rap',
  ],
  electronic: [
    'house',
    'deep house',
    'tech house',
    'afro house',
    'progressive house',
    'techno',
    'trance',
    'drum & bass',
    'dubstep',
    'ambient',
    'synthwave',
    'breakbeat',
    'uk garage',
  ],
  rnbSoulFunk: [
    'contemporary r&b',
    'neo-soul',
    'motown',
    'disco',
    'nu-disco',
    'new jack swing',
    'funk',
  ],
  jazz: [
    'bebop',
    'cool jazz',
    'swing',
    'big band',
    'smooth jazz',
    'jazz fusion',
    'free jazz',
    'modal jazz',
    'acid jazz',
  ],
  blues: [
    'delta blues',
    'chicago blues',
    'electric blues',
    'blues rock',
    'country blues',
    'boogie-woogie',
  ],
  countryFolk: [
    'americana',
    'bluegrass',
    'outlaw country',
    'honky tonk',
    'alt-country',
    'indie folk',
    'singer-songwriter',
    'celtic folk',
  ],
  classical: [
    'classical',
    'orchestral',
    'symphony',
    'instrumental',
    'indian classical',
    'hindustani classical',
    'carnatic',
  ],
  indianSouthAsian: [
    'hindi',
    'tamil',
    'punjabi',
    'haryanvi',
    'bhojpuri',
    'ghazals',
    'indie',
    'echo',
    'charts',
    'indian pop',
    'filmi',
    'devotional',
    'bhajan',
  ],
};

// Strict word boundaries so words like "drama" or "program" do NOT match "ram"
const DEVOTIONAL_REGEX =
  /\b(bhajan|aarti|arti|chalisa|mantra|stotram|kirtan|devotional|shabad|gurbani|shiv|shiva|mahadev|krishna|kanha|radha|hanuman|shree\s+ram|jai\s+shri\s+ram|\bram\b|durga|mata|bhakti|ganesh|ganpati|vishnu|narayan|bhole|bholenath|sai\s*baba|om\s+namah|gayatri)\b/i;

const KPOP_REGEX =
  /\b(k-?pop|korean|bts|blackpink|stray\s*kids|newjeans|twice|seventeen|aespa|ive|enhypen|jung\s*kook|jimin|suga|\bv\b|txt|le\s*sserafim|bigbang|exo|itzy|red\s*velvet)\b/i;

const TAMIL_REGEX =
  /\b(tamil|kollywood|anirudh|ilayaraaja|ilaiyaraaja|yuvan|harris\s*jayaraj|santhosh\s*narayanan|sid\s*sriram|dhanush|vijay|kuthu|gaana|carnatic)\b/i;

const HARYANVI_REGEX =
  /\b(haryanvi|haryanavi|sapna\s*choudhary|masoom\s*sharma|dhanda\s*nyoliwala|raju\s*punjabi|gulzaar\s*chhaniwala|renuka\s*panwar|khasaa\s*aala\s*chahar|amit\s*saini|bintu\s*pabra)\b/i;

const BHOJPURI_REGEX =
  /\b(bhojpuri|khesari\s*lal|pawan\s*singh|nirahua|manoj\s*tiwari|ravi\s*kishan|kalpana\s*patowary|neelkamal\s*singh|akansha\s*dubey|shilpi\s*raj)\b/i;

const PUNJABI_REGEX =
  /\b(punjabi|bhangra|diljit|ap\s*dhillon|karan\s*aujla|sidhu\s*moose|shubh|ammy\s*virk|guru\s*randhawa|harrdy\s*sandhu|jass\s*manak|b\s*praak|talwiinder|cheema\s*y|arjan\s*dhillon|prem\s*dhillon|satinder\s*sartaaj|amrinder\s*gill|gippy\s*grewal)\b/i;

const HINDI_HINT_REGEX =
  /\b(hindi|bollywood|filmi|arijit|shreya\s*ghoshal|anuradha\s*paudwal|kumar\s*sanu|udit\s*narayan|alka\s*yagnik|sonu\s*nigam|\bkk\b|pritam|a\.?\s*r\.?\s*rahman|jubin\s*nautiyal|atif\s*aslam|vishal\s*mishra|sachet|darshan\s*raval|prateek\s*kuhad|anuv\s*jain|jagjit\s*singh|kishore\s*kumar|lata\s*mangeshkar|mohammed\s*rafi|asha\s*bhosle|rd\s*burman|ghazal|gazal|nazm|qawwali|sufi|t-?series|zee\s*music|sony\s*music\s*india|krsna|seedhe\s*maut|divine|raftaar|badshah|honey\s*singh|mitraz|local\s*train|when\s*chai\s*met\s*toast|lucky\s*ali|mohit\s*chauhan|shaan|kailash\s*kher|nusrat|rahat\s*fateh)\b/i;

const ENGLISH_HINT_REGEX =
  /\b(english|billboard|taylor\s*swift|the\s*weeknd|drake|ed\s*sheeran|dua\s*lipa|coldplay|bruno\s*mars|billie\s*eilish|frank\s*ocean|john\s*mayer|fleetwood\s*mac|pink\s*floyd|arctic\s*monkeys|radiohead|sza|kendrick|lana\s*del\s*rey|sabrina\s*carpenter|olivia\s*rodrigo|hozier|post\s*malone|b\.?\s*b\.?\s*king|eric\s*clapton|gary\s*clark|tame\s*impala|cigarettes\s*after\s*sex|clairo|mac\s*demarco|laufey|joji|daniel\s*caesar|giveon|brent\s*faiyaz|nirvana|queen|linkin\s*park|foo\s*fighters|the\s*f16s|the\s*strokes|the\s*1975|keane|snow\s*patrol|metallica|iron\s*maiden|daft\s*punk|skrillex|miles\s*davis|john\s*coltrane)\b/i;

const RETRO_90S_ARTIST_REGEX =
  /\b(90s|80s|70s|retro|old\s*classic|decades|kishore\s*kumar|lata\s*mangeshkar|mohammed\s*rafi|asha\s*bhosle|rd\s*burman|anuradha\s*paudwal|kumar\s*sanu|alka\s*yagnik|udit\s*narayan|jagjit\s*singh|pankaj\s*udhas|mehdi\s*hassan|nadeem[\s-]?shravan|b\.?\s*b\.?\s*king|nirvana|queen|pink\s*floyd|fleetwood\s*mac|eagles|miles\s*davis|motown|muddy\s*waters)\b/i;

const EARLY_2000S_HINT_REGEX =
  /\b(2000s|emraan\s*hashmi|himesh|kunal\s*ganjawala|linkin\s*park|snow\s*patrol|keane|green\s*day|eminem|50\s*cent|akon|usher|lucky\s*ali)\b/i;

export const GENRE_TAXONOMY: GenreTaxonomyNode[] = [
  // Devotional / Bhajan
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'bhajan',
    languages: ['hindi', 'punjabi', 'haryanvi', 'bhojpuri', 'tamil', 'any'],
    energy: 'low',
    moods: ['devotional', 'sleep', 'chill'],
    regex: /\b(bhajan|aarti|arti|chalisa|mantra|stotram|kirtan|shabad|gurbani|devotional|bhakti|shiv|shiva|mahadev|krishna|kanha|hanuman|shree\s+ram|jai\s+shri\s+ram|bhole|bholenath|durga|ganesh|ganpati)\b/i,
  },
  // Metal (before Rock so subgenres match tightly)
  {
    parentGenre: 'metal',
    subGenre: 'nu metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming', 'mood'],
    regex: /\b(nu[\s-]?metal|linkin\s*park|slipknot|korn|deftones|system\s*of\s*a\s*down|limp\s*bizkit)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'metalcore',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming'],
    regex: /\b(metalcore|bring\s*me\s*the\s*horizon|architects|avenged\s*sevenfold|bullet\s*for\s*my\s*valentine)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'thrash metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming'],
    regex: /\b(thrash\s*metal|metallica|slayer|megadeth|anthrax)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'symphonic metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['gaming', 'mood'],
    regex: /\b(symphonic\s*metal|nightwish|epica|within\s*temptation)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'doom metal',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood'],
    regex: /\b(doom\s*metal|black\s*sabbath|electric\s*wizard)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'black metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['mood'],
    regex: /\b(black\s*metal|mayhem|burzum|darkthrone)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'death metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout'],
    regex: /\b(death\s*metal|cannibal\s*corpse|opeth|gojira)\b/i,
  },
  {
    parentGenre: 'metal',
    subGenre: 'heavy metal',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming'],
    regex: /\b(heavy\s*metal|metal|iron\s*maiden|judas\s*priest|pantera)\b/i,
  },
  // Electronic
  {
    parentGenre: 'electronic',
    subGenre: 'drum & bass',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming', 'dance'],
    regex: /\b(drum\s*(?:&|and|n)\s*bass|dnb|liquid\s*dnb|pendulum|fred\s*again)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'dubstep',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['gaming', 'workout', 'party'],
    regex: /\b(dubstep|riddim|skrillex|excision|zeds\s*dead)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'deep house',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['chill', 'dance', 'party'],
    regex: /\b(deep\s*house|disclosure|lane\s*8|black\s*coffee)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'afro house',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['dance', 'party', 'chill'],
    regex: /\b(afro\s*house|keinemusik|rampa|hugle)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'tech house',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance'],
    regex: /\b(tech\s*house|fisher|john\s*summit|dom\s*dolla)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'progressive house',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance', 'gaming'],
    regex: /\b(progressive\s*house|avicii|eric\s*prydz|alesso|swedish\s*house\s*mafia)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'techno',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance', 'workout'],
    regex: /\b(techno|charlotte\s*de\s*witte|amelie\s*lens|hard\s*techno)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'trance',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['dance', 'party', 'gaming'],
    regex: /\b(trance|armin\s*van\s*buuren|tiesto|above\s*&\s*beyond)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'synthwave',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['gaming', 'chill', 'decades'],
    regex: /\b(synthwave|retrowave|outrun|kavinsky|timecop1983|carpenter\s*brut)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'uk garage',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['dance', 'chill'],
    regex: /\b(uk\s*garage|ukg|2[\s-]?step|sammy\s*virji)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'breakbeat',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['dance', 'gaming'],
    regex: /\b(breakbeat|breaks|prodigy|chemical\s*brothers)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'ambient',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['sleep', 'student', 'chill', 'instrumental'],
    regex: /\b(ambient|brian\s*eno|drone|soundscape|meditation|sleep\s*music)\b/i,
  },
  {
    parentGenre: 'electronic',
    subGenre: 'house',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance', 'workout'],
    regex: /\b(house|edm|electronic|calvin\s*harris|kygo|martin\s*garrix|daft\s*punk|marshmello|zouk)\b/i,
  },
  // Hip-Hop
  {
    parentGenre: 'hipHop',
    subGenre: 'lo-fi hip-hop',
    languages: ['english', 'hindi', 'any'],
    energy: 'low',
    moods: ['student', 'chill', 'sleep', 'instrumental'],
    regex: /\b(lo[\s-]?fi|lofi\s*hip[\s-]?hop|chillhop|study\s*beats|nujabes|j\s*dilla)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'drill',
    languages: ['english', 'punjabi', 'hindi', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming', 'party'],
    regex: /\b(drill|pop\s*smoke|central\s*cee|uk\s*drill|ny\s*drill)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'trap',
    languages: ['english', 'hindi', 'punjabi', 'any'],
    energy: 'high',
    moods: ['workout', 'party', 'gaming'],
    regex: /\b(trap|travis\s*scott|future|metro\s*boomin|21\s*savage|playboi\s*carti|migos|sidhu\s*moose|shubh)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'boom bap',
    languages: ['english', 'hindi', 'any'],
    energy: 'mid',
    moods: ['mood', 'decades', 'chill'],
    regex: /\b(boom\s*bap|nas|wu[\s-]?tang|mob\s*deep|joey\s*bada\$\$|j\.?\s*cole|krsna)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'jazz rap',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['chill', 'student', 'mood'],
    regex: /\b(jazz\s*rap|tribe\s*called\s*quest|mf\s*doom|common|mick\s*jenkins)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'cloud rap',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['chill', 'mood'],
    regex: /\b(cloud\s*rap|yung\s*lean|bladee|lil\s*peep|a\$ap\s*rocky)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'grime',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming'],
    regex: /\b(grime|stormzy|skepta|wiley)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'gangsta rap',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'decades'],
    regex: /\b(gangsta\s*rap|tupac|2pac|biggie|notorious|nwa|snoop\s*dogg|dr\.?\s*dre)\b/i,
  },
  {
    parentGenre: 'hipHop',
    subGenre: 'alternative rap',
    languages: ['english', 'hindi', 'punjabi', 'any'],
    energy: 'mid',
    moods: ['mood', 'workout', 'trending'],
    regex: /\b(hip[\s-]?hop|rap|dhh|desi\s*hip[\s-]?hop|kendrick|drake|kanye|eminem|seedhe\s*maut|divine|raftaar|talha\s*anjum|hanumankind|badshah|karan\s*aujla|ap\s*dhillon)\b/i,
  },
  // Jazz
  {
    parentGenre: 'jazz',
    subGenre: 'cool jazz',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['chill', 'student', 'sleep'],
    regex: /\b(cool\s*jazz|miles\s*davis|chet\s*baker|dave\s*brubeck|bill\s*evans)\b/i,
  },
  {
    parentGenre: 'jazz',
    subGenre: 'smooth jazz',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['chill', 'sleep', 'instrumental'],
    regex: /\b(smooth\s*jazz|kenny\s*g|norah\s*jones|sade)\b/i,
  },
  {
    parentGenre: 'jazz',
    subGenre: 'bebop',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['instrumental', 'decades'],
    regex: /\b(bebop|charlie\s*parker|dizzy\s*gillespie|thelonious\s*monk)\b/i,
  },
  {
    parentGenre: 'jazz',
    subGenre: 'jazz fusion',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['instrumental', 'student'],
    regex: /\b(jazz\s*fusion|herbie\s*hancock|weather\s*report|snarky\s*puppy)\b/i,
  },
  {
    parentGenre: 'jazz',
    subGenre: 'swing',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['dance', 'decades'],
    regex: /\b(swing|big\s*band|frank\s*sinatra|duke\s*ellington|count\s*basie|louis\s*armstrong)\b/i,
  },
  {
    parentGenre: 'jazz',
    subGenre: 'acid jazz',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['chill', 'dance'],
    regex: /\b(acid\s*jazz|jamiroquai|jazz\s*matazz|john\s*coltrane|jazz)\b/i,
  },
  // Blues
  {
    parentGenre: 'blues',
    subGenre: 'electric blues',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'decades', 'chill'],
    regex: /\b(electric\s*blues|b\.?\s*b\.?\s*king|stevie\s*ray|srv|albert\s*king|buddy\s*guy|gary\s*clark)\b/i,
  },
  {
    parentGenre: 'blues',
    subGenre: 'chicago blues',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'decades'],
    regex: /\b(chicago\s*blues|muddy\s*waters|howlin\s*wolf)\b/i,
  },
  {
    parentGenre: 'blues',
    subGenre: 'delta blues',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['mood', 'chill', 'decades'],
    regex: /\b(delta\s*blues|robert\s*johnson|son\s*house)\b/i,
  },
  {
    parentGenre: 'blues',
    subGenre: 'blues rock',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill'],
    regex: /\b(blues\s*rock|blues|eric\s*clapton|john\s*mayer|joe\s*bonamassa|jimi\s*hendrix)\b/i,
  },
  // Classical
  {
    parentGenre: 'classical',
    subGenre: 'hindustani classical',
    languages: ['hindi', 'any'],
    energy: 'low',
    moods: ['instrumental', 'sleep', 'student', 'chill'],
    regex: /\b(hindustani|raga|raag|sitar|tabla|flute|bansuri|ravi\s*shankar|zakir\s*hussain|hariprasad|sarod|indian\s*classical)\b/i,
  },
  {
    parentGenre: 'classical',
    subGenre: 'carnatic',
    languages: ['tamil', 'any'],
    energy: 'low',
    moods: ['instrumental', 'devotional', 'chill'],
    regex: /\b(carnatic|m\.?\s*s\.?\s*subbulakshmi|veena|mridangam)\b/i,
  },
  {
    parentGenre: 'classical',
    subGenre: 'orchestral',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['instrumental', 'student', 'sleep'],
    regex: /\b(classical|orchestra|orchestral|symphony|mozart|beethoven|chopin|bach|vivaldi|hans\s*zimmer|ludovico|piano\s*solo)\b/i,
  },
  // R&B / Soul / Funk
  {
    parentGenre: 'rnbSoulFunk',
    subGenre: 'neo-soul',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['love', 'mood', 'chill'],
    regex: /\b(neo[\s-]?soul|d'angelo|erykah\s*badu|frank\s*ocean|daniel\s*caesar|sza|giveon|brent\s*faiyaz|h\.e\.r\.)\b/i,
  },
  {
    parentGenre: 'rnbSoulFunk',
    subGenre: 'disco',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance', 'decades'],
    regex: /\b(nu[\s-]?disco|disco|bee\s*gees|donna\s*summer|earth\s*wind)\b/i,
  },
  {
    parentGenre: 'rnbSoulFunk',
    subGenre: 'funk',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['dance', 'party'],
    regex: /\b(funk|james\s*brown|anderson\s*\.?paak|vulfpeck|silk\s*sonic|bruno\s*mars)\b/i,
  },
  {
    parentGenre: 'rnbSoulFunk',
    subGenre: 'motown',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['love', 'decades'],
    regex: /\b(motown|stevie\s*wonder|marvin\s*gaye|aretha\s*franklin|supremes)\b/i,
  },
  {
    parentGenre: 'rnbSoulFunk',
    subGenre: 'contemporary r&b',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['love', 'mood', 'chill'],
    regex: /\b(r&b|rnb|new\s*jack\s*swing|the\s*weeknd|usher|alicia\s*keys|beyonce|khalid|summer\s*walker)\b/i,
  },
  // Country & Folk
  {
    parentGenre: 'countryFolk',
    subGenre: 'indie folk',
    languages: ['english', 'hindi', 'any'],
    energy: 'low',
    moods: ['chill', 'student', 'mood'],
    regex: /\b(indie\s*folk|bon\s*iver|hozier|lumineers|fleet\s*foxes|lord\s*huron|vance\s*joy|sufjan)\b/i,
  },
  {
    parentGenre: 'countryFolk',
    subGenre: 'singer-songwriter',
    languages: ['english', 'hindi', 'any'],
    energy: 'low',
    moods: ['chill', 'love', 'mood'],
    regex: /\b(singer[\s-]?songwriter|acoustic|folk|ed\s*sheeran|bob\s*dylan|nick\s*drake|elliott\s*smith)\b/i,
  },
  {
    parentGenre: 'countryFolk',
    subGenre: 'americana',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['chill', 'mood'],
    regex: /\b(americana|bluegrass|outlaw\s*country|honky\s*tonk|alt[\s-]?country|celtic\s*folk|johnny\s*cash|zach\s*bryan|chris\s*stapleton|country)\b/i,
  },
  // Rock
  {
    parentGenre: 'rock',
    subGenre: 'pop punk',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['workout', 'gaming', 'decades'],
    regex: /\b(pop\s*punk|punk\s*rock|punk|green\s*day|blink[\s-]?182|paramore|my\s*chemical\s*romance)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'shoegaze',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill', 'sleep'],
    regex: /\b(shoegaze|slowdive|my\s*bloody\s*valentine|cocteau\s*twins|beach\s*house)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'grunge',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['mood', 'decades'],
    regex: /\b(grunge|nirvana|pearl\s*jam|soundgarden|alice\s*in\s*chains)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'psychedelic rock',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill'],
    regex: /\b(psychedelic|tame\s*impala|pink\s*floyd|the\s*doors|king\s*gizzard)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'progressive rock',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['instrumental', 'mood'],
    regex: /\b(progressive\s*rock|prog\s*rock|tool|porcupine\s*tree|rush|yes\b)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'post-punk',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill'],
    regex: /\b(post[\s-]?punk|joy\s*division|the\s*smiths|the\s*cure|interpol)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'indie rock',
    languages: ['english', 'hindi', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill', 'trending'],
    regex: /\b(indie[\s-]?rock|garage\s*rock|the\s*f16s|arctic\s*monkeys|the\s*strokes|the\s*1975|local\s*train|parvaaz|peter\s*cat)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'alternative rock',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill'],
    regex: /\b(alternative\s*rock|alt[\s-]?rock|radiohead|foo\s*fighters|red\s*hot\s*chili|muse|coldplay|snow\s*patrol|keane|the\s*fray)\b/i,
  },
  {
    parentGenre: 'rock',
    subGenre: 'classic rock',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['decades', 'mood'],
    regex: /\b(classic\s*rock|soft\s*rock|rock|fleetwood|eagles|queen|led\s*zeppelin|guns\s*n\s*roses|rolling\s*stones|beatles|ac\/dc)\b/i,
  },
  // Indian / South Asian
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'ghazals',
    languages: ['hindi', 'punjabi'],
    energy: 'low',
    moods: ['sleep', 'mood', 'chill', 'decades'],
    regex: /\b(ghazal|gazal|nazm|shayari|jagjit\s*singh|mehdi\s*hassan|ghulam\s*ali|pankaj\s*udhas)\b/i,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'echo',
    languages: ['hindi', 'punjabi', 'english', 'any'],
    energy: 'low',
    moods: ['sleep', 'chill', 'mood'],
    regex: /\b(echo|slowed|reverb|sufi|qawwali|nusrat|rahat\s*fateh|sukoon)\b/i,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'haryanvi',
    languages: ['haryanvi'],
    energy: 'high',
    moods: ['party', 'dance', 'workout'],
    regex: HARYANVI_REGEX,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'bhojpuri',
    languages: ['bhojpuri'],
    energy: 'high',
    moods: ['party', 'dance'],
    regex: BHOJPURI_REGEX,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'tamil',
    languages: ['tamil'],
    energy: 'mid',
    moods: ['love', 'trending', 'dance'],
    regex: TAMIL_REGEX,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'indie',
    languages: ['hindi', 'punjabi'],
    energy: 'low',
    moods: ['chill', 'love', 'mood'],
    regex: /\b(anuv\s*jain|prateek\s*kuhad|when\s*chai\s*met\s*toast|mitraz|o\s*sanam|lucky\s*ali|indian\s*indie|hindi\s*indie|ritviz)\b/i,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'punjabi',
    languages: ['punjabi'],
    energy: 'high',
    moods: ['party', 'dance', 'workout', 'trending'],
    regex: PUNJABI_REGEX,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'filmi',
    languages: ['hindi'],
    energy: 'mid',
    moods: ['love', 'decades', 'mood'],
    regex: RETRO_90S_ARTIST_REGEX,
  },
  {
    parentGenre: 'indianSouthAsian',
    subGenre: 'indian pop',
    languages: ['hindi'],
    energy: 'mid',
    moods: ['love', 'trending', 'mood'],
    regex: /\b(indian\s*pop|hindi|bollywood|arijit|shreya|jubin|atif|darshan|vishal\s*mishra|pritam|sonu\s*nigam|kk)\b/i,
  },
  // Pop
  {
    parentGenre: 'pop',
    subGenre: 'k-pop',
    languages: ['k-pop'],
    energy: 'high',
    moods: ['party', 'dance', 'trending'],
    regex: KPOP_REGEX,
  },
  {
    parentGenre: 'pop',
    subGenre: 'j-pop',
    languages: ['other', 'english', 'any'],
    energy: 'mid',
    moods: ['gaming', 'dance'],
    regex: /\b(j-?pop|japanese|anime|yoasobi|ado|kenshi\s*yonezu)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'c-pop',
    languages: ['other', 'any'],
    energy: 'mid',
    moods: ['chill', 'love'],
    regex: /\b(c-?pop|mandopop|cantopop|jay\s*chou)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'bedroom pop',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['chill', 'sleep', 'student', 'mood'],
    regex: /\b(bedroom\s*pop|clairo|boy\s*pablo|cuco|beabadoobee|men\s*i\s*trust|mac\s*demarco)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'indie pop',
    languages: ['english', 'any'],
    energy: 'low',
    moods: ['chill', 'mood', 'love'],
    regex: /\b(indie[\s-]?pop|cigarettes\s*after\s*sex|laufey|joji|lana\s*del\s*rey|conan\s*gray)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'hyperpop',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['gaming', 'party', 'dance'],
    regex: /\b(hyperpop|charli\s*xcx|100\s*gecs|sophie)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'art pop',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['mood', 'chill'],
    regex: /\b(art\s*pop|bjork|fka\s*twigs|lorde|kate\s*bush|mitski)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'synth-pop',
    languages: ['english', 'any'],
    energy: 'mid',
    moods: ['dance', 'trending', 'mood'],
    regex: /\b(synth[\s-]?pop|electropop|m83|chvrches|depeche\s*mode|billie\s*eilish|troye\s*sivan)\b/i,
  },
  {
    parentGenre: 'pop',
    subGenre: 'dance-pop',
    languages: ['english', 'any'],
    energy: 'high',
    moods: ['party', 'dance', 'trending'],
    regex: /\b(dance[\s-]?pop|pop|taylor\s*swift|dua\s*lipa|sabrina\s*carpenter|ariana\s*grande|olivia\s*rodrigo|katy\s*perry|lady\s*gaga|justin\s*bieber)\b/i,
  },
];

const ADJACENT_PARENT_GROUPS: Array<Set<string>> = [
  new Set(['indianSouthAsian', 'pop', 'countryFolk']),
  new Set(['rock', 'metal', 'blues']),
  new Set(['rock', 'countryFolk', 'pop']),
  new Set(['rnbSoulFunk', 'hipHop', 'jazz', 'blues']),
  new Set(['electronic', 'pop', 'hipHop']),
  new Set(['classical', 'jazz', 'countryFolk']),
];

const MOOD_TAG_RULES: Array<{ tag: MoodAndActivityTag; regex: RegExp }> = [
  { tag: 'devotional', regex: DEVOTIONAL_REGEX },
  { tag: 'sleep', regex: /\b(sleep|ambient|lullaby|calm|peaceful|rain|night|midnight|quiet|serene|sukoon|healing|flute|slow)\b/i },
  { tag: 'love', regex: /\b(love|romantic|pyaar|ishq|mohabbat|dil|sanam|heart|kiss|darling|tum\s*hi\s*ho|kesariya|raataan)\b/i },
  { tag: 'mood', regex: /\b(mood|sad|heartbreak|dard|rona|bewafa|judai|alone|lonely|tanhai|alvida|khamoshi|deewaron|deewaaron|melanchol|blue|echo)\b/i },
  { tag: 'party', regex: /\b(party|club|dj|bhangra|item|naach|banger|friday|weekend|turn\s*up|celebration|shaadi|sangeet|festive)\b/i },
  { tag: 'dance', regex: /\b(dance|groove|disco|house|edm|kuthu|dhol|nach|electronic|synth[\s-]?pop|funk)\b/i },
  { tag: 'workout', regex: /\b(workout|gym|run|running|fitness|pump|beast|cardio|lift|josh|bhaag|trap|drill|metal|punk|dubstep|drum\s*(?:&|and|n)\s*bass)\b/i },
  { tag: 'gaming', regex: /\b(gaming|game|synthwave|dubstep|phonk|cyberpunk|anime|dnb|drum\s*(?:&|and|n)\s*bass|metalcore|electronic)\b/i },
  { tag: 'student', regex: /\b(student|study|focus|deep\s*work|coding|reading|library|lo[\s-]?fi|lofi|chillhop|concentration|piano)\b/i },
  { tag: 'chill', regex: /\b(chill|mellow|easy|smooth|soft|breeze|acoustic|indie|shaam|relax|sukoon|cafe|sunset)\b/i },
  { tag: 'decades', regex: /\b(90s|80s|70s|2000s|retro|classic|old\s*gold|evergreen|nostalgic|decades|kishore|lata|rafi|sanu|paudwal)\b/i },
  { tag: 'instrumental', regex: /\b(instrumental|orchestra|symphony|classical|sitar|flute|bansuri|violin|guitar\s*solo|piano\s*solo|raga)\b/i },
  { tag: 'trending', regex: /\b(trending|chart|top\s*50|top\s*25|viral|hit|billboard|superhit|latest)\b/i },
];

const HIGH_ENERGY_REGEX =
  /\b(workout|gym|party|club|dj|trap|drill|metal|punk|dubstep|drum\s*(?:&|and|n)\s*bass|dnb|dance|bhangra|kuthu|haryanvi|bhojpuri|techno|trance|edm|hype|banger|josh|dhol)\b/i;

const LOW_ENERGY_REGEX =
  /\b(sleep|ambient|lo[\s-]?fi|lofi|acoustic|ghazal|gazal|sad|heartbreak|student|study|focus|classical|raga|bhajan|aarti|chalisa|mantra|kirtan|calm|peaceful|ballad|slow|rain|midnight|sukoon|echo)\b/i;

function detectLanguage(track: Partial<Track>, hay: string): TrackLanguage {
  const langRaw = (track.language || '').toLowerCase().trim();
  if (langRaw.includes('korean') || langRaw.includes('k-pop') || langRaw.includes('kpop')) return 'k-pop';
  if (langRaw.includes('haryanvi') || langRaw.includes('haryanavi')) return 'haryanvi';
  if (langRaw.includes('bhojpuri')) return 'bhojpuri';
  if (langRaw.includes('tamil')) return 'tamil';
  if (langRaw.includes('punjabi')) return 'punjabi';
  if (langRaw.includes('hindi') || langRaw.includes('urdu')) return 'hindi';
  if (langRaw.includes('english')) return 'english';

  if (KPOP_REGEX.test(hay)) return 'k-pop';
  if (HARYANVI_REGEX.test(hay)) return 'haryanvi';
  if (BHOJPURI_REGEX.test(hay)) return 'bhojpuri';
  if (TAMIL_REGEX.test(hay)) return 'tamil';
  if (DEVOTIONAL_REGEX.test(hay)) return 'hindi';
  if (PUNJABI_REGEX.test(hay)) return 'punjabi';
  if (HINDI_HINT_REGEX.test(hay)) return 'hindi';
  if (ENGLISH_HINT_REGEX.test(hay)) return 'english';

  const yearNum = Number(track.year);
  if (
    Number.isFinite(yearNum) &&
    yearNum > 0 &&
    yearNum <= 2005 &&
    /\b(kumar|singh|sharma|verma|paudwal|sanu|yagnik|narayan|rafi|mangeshkar)\b/i.test(hay)
  ) {
    return 'hindi';
  }
  return 'other';
}

function detectEra(track: Partial<Track>, hay: string): TrackEra {
  const yearNum = Number(String(track.year || '').slice(0, 4));
  if (Number.isFinite(yearNum) && yearNum >= 1950 && yearNum <= 2035) {
    if (yearNum < 2000) return '90s';
    if (yearNum < 2010) return '2000s';
    if (yearNum < 2020) return '2010s';
    return 'latest';
  }
  if (RETRO_90S_ARTIST_REGEX.test(hay)) return '90s';
  if (EARLY_2000S_HINT_REGEX.test(hay)) return '2000s';
  if (/\b(2010s|201[0-9])\b/.test(hay)) return '2010s';
  if (/\b(202[0-9]|latest|new\s+release|trending)\b/i.test(hay)) return 'latest';
  return 'unknown';
}

function extractMoods(
  hay: string,
  baseMoods: MoodAndActivityTag[],
  era: TrackEra,
  isDevotional: boolean
): string[] {
  const set = new Set<string>(baseMoods);
  if (isDevotional) {
    set.add('devotional');
    set.add('sleep');
    set.add('chill');
  }
  if (era === '90s' || era === '2000s') {
    set.add('decades');
  }
  for (const rule of MOOD_TAG_RULES) {
    if (rule.regex.test(hay)) {
      set.add(rule.tag);
    }
    if (set.size >= 5) break;
  }
  if (set.size === 0) set.add('chill');
  return Array.from(set);
}

function detectEnergy(
  hay: string,
  defaultEnergy: TrackEnergy,
  moods: string[],
  isDevotional: boolean
): TrackEnergy {
  if (isDevotional) return 'low';
  if (HIGH_ENERGY_REGEX.test(hay)) return 'high';
  if (LOW_ENERGY_REGEX.test(hay)) return 'low';
  if (moods.some((m) => m === 'workout' || m === 'party' || m === 'dance')) return 'high';
  if (moods.some((m) => m === 'sleep' || m === 'student' || m === 'instrumental')) return 'low';
  return defaultEnergy;
}

const vibeCache = new Map<string, TrackVibe>();
const VIBE_CACHE_MAX = 1500;

function getCacheKey(track: Partial<Track>): string {
  return `${track.id || ''}|${track.title || ''}|${track.artist || ''}|${track.year || ''}|${track.genre || ''}|${track.language || ''}`;
}

export function classifyTrackVibe(track: Partial<Track>): TrackVibe {
  const cacheKey = getCacheKey(track);
  const cached = vibeCache.get(cacheKey);
  if (cached) return cached;

  const hay = `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${track.genre || ''} ${track.language || ''}`;
  const isDevotional = DEVOTIONAL_REGEX.test(hay);
  let language = detectLanguage(track, hay);
  const era = detectEra(track, hay);

  let parentGenre = (track.genre || '').toLowerCase().trim() || 'general';
  let subGenre = parentGenre;
  let baseMoods: MoodAndActivityTag[] = [];
  let defaultEnergy: TrackEnergy = 'mid';

  if (isDevotional) {
    if (language === 'other') language = 'hindi';
    parentGenre = 'indianSouthAsian';
    subGenre = /\baarti|arti|chalisa|mantra|kirtan|shabad\b/i.test(hay) ? 'devotional' : 'bhajan';
    baseMoods = ['devotional', 'sleep', 'chill'];
    defaultEnergy = 'low';
  } else {
    let matchedNode: GenreTaxonomyNode | undefined;
    if (language !== 'other') {
      matchedNode = GENRE_TAXONOMY.find(
        (node) =>
          node.subGenre !== 'bhajan' &&
          node.languages.includes(language) &&
          node.regex.test(hay)
      );
    }
    if (!matchedNode) {
      matchedNode = GENRE_TAXONOMY.find(
        (node) => node.subGenre !== 'bhajan' && node.regex.test(hay)
      );
    }
    if (matchedNode) {
      parentGenre = matchedNode.parentGenre;
      subGenre = matchedNode.subGenre;
      baseMoods = matchedNode.moods;
      defaultEnergy = matchedNode.energy;
      if (language === 'other') {
        const firstSpecific = matchedNode.languages.find((l) => l !== 'any');
        if (firstSpecific) language = firstSpecific;
      }
    } else if (language === 'hindi') {
      parentGenre = 'indianSouthAsian';
      subGenre = era === '90s' ? 'filmi' : 'indian pop';
      baseMoods = era === '90s' ? ['decades', 'love'] : ['love', 'chill'];
      defaultEnergy = era === '90s' ? 'low' : 'mid';
    } else if (language === 'punjabi') {
      parentGenre = 'indianSouthAsian';
      subGenre = 'punjabi';
      baseMoods = ['party', 'dance', 'trending'];
      defaultEnergy = 'high';
    } else if (language === 'english') {
      parentGenre = 'pop';
      subGenre = 'dance-pop';
      baseMoods = ['chill', 'trending'];
      defaultEnergy = 'mid';
    } else if (language === 'tamil') {
      parentGenre = 'indianSouthAsian';
      subGenre = 'tamil';
      baseMoods = ['love', 'trending'];
      defaultEnergy = 'mid';
    } else if (language === 'haryanvi') {
      parentGenre = 'indianSouthAsian';
      subGenre = 'haryanvi';
      baseMoods = ['party', 'dance'];
      defaultEnergy = 'high';
    } else if (language === 'bhojpuri') {
      parentGenre = 'indianSouthAsian';
      subGenre = 'bhojpuri';
      baseMoods = ['party', 'dance'];
      defaultEnergy = 'high';
    } else if (language === 'k-pop') {
      parentGenre = 'pop';
      subGenre = 'k-pop';
      baseMoods = ['party', 'dance', 'trending'];
      defaultEnergy = 'high';
    }
  }

  const moods = extractMoods(hay, baseMoods, era, isDevotional);
  const vibe: TrackVibe = {
    language,
    era,
    parentGenre,
    subGenre,
    moods,
    energy: detectEnergy(hay, defaultEnergy, moods, isDevotional),
    isDevotional,
  };

  if (vibeCache.size >= VIBE_CACHE_MAX) {
    const oldest = vibeCache.keys().next().value;
    if (oldest !== undefined) vibeCache.delete(oldest);
  }
  vibeCache.set(cacheKey, vibe);
  return vibe;
}

const ERA_ORDER: Record<TrackEra, number> = {
  '90s': 0,
  '2000s': 1,
  '2010s': 2,
  latest: 3,
  unknown: -1,
};

const ENERGY_ORDER: Record<TrackEnergy, number> = {
  low: 0,
  mid: 1,
  high: 2,
};

export interface RollingSeedVibe {
  vibe: TrackVibe;
  weights: number[];
  sourceCount: number;
}

/**
 * Rolling 3-track Seed Window (latest = 50%, 2nd last = 30%, 3rd last = 20%)
 * so one accidental click never derails the active session vibe.
 */
export function computeRollingSeedVibe(tracks: Track[]): RollingSeedVibe {
  const valid = tracks.filter(Boolean).slice(-3).reverse(); // [latest, 2nd, 3rd]
  if (valid.length === 0) {
    return {
      vibe: {
        language: 'other',
        era: 'unknown',
        parentGenre: 'general',
        subGenre: 'general',
        moods: ['chill'],
        energy: 'mid',
        isDevotional: false,
      },
      weights: [],
      sourceCount: 0,
    };
  }
  const rawWeights = valid.length === 1 ? [1] : valid.length === 2 ? [0.625, 0.375] : [0.5, 0.3, 0.2];
  const vibes = valid.map((t) => classifyTrackVibe(t));

  // If latest track is devotional, lock devotional strictly immediately
  if (vibes[0].isDevotional) {
    return { vibe: vibes[0], weights: rawWeights, sourceCount: valid.length };
  }

  const pickWeighted = <K extends string>(items: Array<{ val: K; w: number }>, ignore?: K): K => {
    const sums = new Map<K, number>();
    for (const item of items) {
      if (ignore !== undefined && item.val === ignore) continue;
      sums.set(item.val, (sums.get(item.val) || 0) + item.w);
    }
    const best = Array.from(sums.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
    return best ?? items[0].val;
  };

  const language = pickWeighted(
    vibes.map((v, i) => ({ val: v.language, w: rawWeights[i] })),
    'other'
  );
  const era = pickWeighted(
    vibes.map((v, i) => ({ val: v.era, w: rawWeights[i] })),
    'unknown'
  );
  const parentGenre = pickWeighted(
    vibes.map((v, i) => ({ val: v.parentGenre, w: rawWeights[i] })),
    'general'
  );
  const subGenre = pickWeighted(
    vibes.map((v, i) => ({ val: v.subGenre, w: rawWeights[i] })),
    'general'
  );

  // Weighted energy average
  const energyAvg = vibes.reduce((sum, v, i) => sum + ENERGY_ORDER[v.energy] * rawWeights[i], 0);
  const energy: TrackEnergy = energyAvg >= 1.45 ? 'high' : energyAvg <= 0.55 ? 'low' : 'mid';

  // Weighted mood aggregation (top 4)
  const moodWeights = new Map<string, number>();
  vibes.forEach((v, i) => {
    for (const m of v.moods) {
      moodWeights.set(m, (moodWeights.get(m) || 0) + rawWeights[i]);
    }
  });
  const moods = Array.from(moodWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([m]) => m);

  return {
    vibe: {
      language,
      era,
      parentGenre,
      subGenre,
      moods: moods.length > 0 ? moods : vibes[0].moods,
      energy,
      isDevotional: false,
    },
    weights: rawWeights,
    sourceCount: valid.length,
  };
}

/**
 * Exact Weighted Autoplay Similarity Math:
 * score = (0.35 * subGenreSimilarity) + (0.25 * moodOverlap) + (0.15 * eraProximity)
 *       + (0.15 * energySmoothness) + (0.10 * userAffinity) - sessionSkipPenalty
 */
export function computeWeightedAutoplayScore(
  seed: TrackVibe,
  candidate: TrackVibe,
  options: {
    userAffinity?: number; // normalized 0..1
    sessionSkipPenalty?: number; // >= 0
  } = {}
): number {
  // Hard gates (return negative sentinel)
  if (seed.isDevotional !== candidate.isDevotional) return -10;
  if (
    seed.language !== 'other' &&
    candidate.language !== 'other' &&
    seed.language !== candidate.language
  ) {
    return -10;
  }

  // subGenreSimilarity: 1.0 exact, 0.6 sibling in same parentGenre, 0.2 adjacent
  let subGenreSimilarity = 0;
  if (seed.subGenre === candidate.subGenre && seed.subGenre !== 'general') {
    subGenreSimilarity = 1.0;
  } else if (seed.parentGenre === candidate.parentGenre && seed.parentGenre !== 'general') {
    subGenreSimilarity = 0.6;
  } else if (
    ADJACENT_PARENT_GROUPS.some(
      (grp) => grp.has(seed.parentGenre) && grp.has(candidate.parentGenre)
    )
  ) {
    subGenreSimilarity = 0.2;
  }

  // moodOverlap: Jaccard overlap on moods/activity tags (0..1)
  const seedMoods = new Set(seed.moods);
  const candMoods = new Set(candidate.moods);
  let intersection = 0;
  for (const m of seedMoods) {
    if (candMoods.has(m)) intersection += 1;
  }
  const union = new Set([...seedMoods, ...candMoods]).size || 1;
  const moodOverlap = intersection / union;

  // eraProximity: 1.0 same era, 0.6 adjacent decade
  let eraProximity = 0.3;
  if (seed.era !== 'unknown' && candidate.era !== 'unknown') {
    const dist = Math.abs(ERA_ORDER[seed.era] - ERA_ORDER[candidate.era]);
    eraProximity = dist === 0 ? 1.0 : dist === 1 ? 0.6 : 0.1;
  }

  // energySmoothness: 1.0 same energy, 0.6 adjacent, 0.15 high<->low jump
  const eDist = Math.abs(ENERGY_ORDER[seed.energy] - ENERGY_ORDER[candidate.energy]);
  const energySmoothness = eDist === 0 ? 1.0 : eDist === 1 ? 0.6 : 0.15;

  const userAffinity = Math.max(0, Math.min(1, options.userAffinity ?? 0.5));
  const sessionSkipPenalty = Math.max(0, options.sessionSkipPenalty ?? 0);

  return (
    0.35 * subGenreSimilarity +
    0.25 * moodOverlap +
    0.15 * eraProximity +
    0.15 * energySmoothness +
    0.1 * userAffinity -
    sessionSkipPenalty
  );
}

/**
 * Scaled 0..100 compatibility score backed by computeWeightedAutoplayScore.
 */
export function computeVibeSimilarity(seed: TrackVibe, candidate: TrackVibe): number {
  const weighted = computeWeightedAutoplayScore(seed, candidate, {
    userAffinity: 0.5,
    sessionSkipPenalty: 0,
  });
  if (weighted < 0) return -100;
  if (seed.isDevotional && candidate.isDevotional) {
    return seed.subGenre === candidate.subGenre ? 100 : 88;
  }
  return Math.round(weighted * 100);
}

export function matchesAutoplayVibe(seed: Track, candidate: Track): boolean {
  const s = classifyTrackVibe(seed);
  const c = classifyTrackVibe(candidate);
  const weighted = computeWeightedAutoplayScore(s, c, { userAffinity: 0.5 });
  if (weighted < 0) return false;
  if (s.isDevotional && c.isDevotional) return true;
  if (weighted >= 0.42) return true;
  return s.language !== 'other' && s.language === c.language && weighted >= 0.3;
}

/**
 * Detects explicit category / mood / genre intent inside a Search query
 * (e.g., "90s hindi", "workout rap", "sleep", "ghazal", "blues", "indie rock").
 */
export function computeQueryVibeIntent(rawQuery: string): Partial<TrackVibe> | null {
  const q = (rawQuery || '').trim();
  if (!q || q.length < 3) return null;
  const hasCategoryKeyword =
    /\b(90s|2000s|2010s|80s|70s|latest|retro|decades|hindi|english|punjabi|tamil|haryanvi|bhojpuri|k-?pop|j-?pop|c-?pop|filmi|sad|heartbreak|love|romantic|chill|lofi|lo-?fi|sleep|ambient|echo|party|dance|workout|gym|student|study|focus|gaming|instrumental|trending|charts?|mood|bhajan|aarti|chalisa|mantra|devotional|ghazals?|gazals?|sufi|qawwali|rock|indie\s*rock|classic\s*rock|punk|grunge|shoegaze|metal|metalcore|blues|jazz|funk|disco|soul|r&b|rnb|country|folk|classical|hindustani|carnatic|hip[\s-]?hop|rap|trap|drill|house|techno|trance|dubstep|drum\s*(?:&|and|n)\s*bass|synthwave|pop)\b/i.test(
      q
    );
  if (!hasCategoryKeyword) return null;
  const inferred = classifyTrackVibe({ title: q });
  return {
    language: inferred.language !== 'other' ? inferred.language : undefined,
    era: inferred.era !== 'unknown' ? inferred.era : undefined,
    parentGenre: inferred.parentGenre !== 'general' ? inferred.parentGenre : undefined,
    subGenre: inferred.subGenre !== 'general' ? inferred.subGenre : undefined,
    moods: inferred.moods,
    energy: inferred.energy,
    isDevotional: inferred.isDevotional,
  };
}

export interface UserVibeProfile {
  topLanguages: Map<TrackLanguage, number>;
  topParentGenres: Map<string, number>;
  topSubGenres: Map<string, number>;
  topMoods: Map<string, number>;
  topEras: Map<TrackEra, number>;
  preferredEnergy: TrackEnergy;
}

export function buildVibeProfileSummary(tracks: Partial<Track>[]): UserVibeProfile {
  const topLanguages = new Map<TrackLanguage, number>();
  const topParentGenres = new Map<string, number>();
  const topSubGenres = new Map<string, number>();
  const topMoods = new Map<string, number>();
  const topEras = new Map<TrackEra, number>();
  const energyCounts: Record<TrackEnergy, number> = { low: 0, mid: 0, high: 0 };

  for (const t of tracks.slice(0, 80)) {
    const v = classifyTrackVibe(t);
    if (v.language !== 'other') {
      topLanguages.set(v.language, (topLanguages.get(v.language) || 0) + 1);
    }
    if (v.parentGenre !== 'general') {
      topParentGenres.set(v.parentGenre, (topParentGenres.get(v.parentGenre) || 0) + 1);
    }
    if (v.subGenre !== 'general') {
      topSubGenres.set(v.subGenre, (topSubGenres.get(v.subGenre) || 0) + 1);
    }
    for (const m of v.moods) {
      topMoods.set(m, (topMoods.get(m) || 0) + 1);
    }
    if (v.era !== 'unknown') {
      topEras.set(v.era, (topEras.get(v.era) || 0) + 1);
    }
    energyCounts[v.energy] += 1;
  }

  let preferredEnergy: TrackEnergy = 'mid';
  if (energyCounts.high >= energyCounts.mid && energyCounts.high >= energyCounts.low) {
    preferredEnergy = 'high';
  } else if (energyCounts.low >= energyCounts.mid && energyCounts.low >= energyCounts.high) {
    preferredEnergy = 'low';
  }

  return { topLanguages, topParentGenres, topSubGenres, topMoods, topEras, preferredEnergy };
}

export function formatVibeSubtitle(tracks: Track[]): string {
  if (tracks.length === 0) return '';
  const profile = buildVibeProfileSummary(tracks.slice(0, 8));
  const topLang = Array.from(profile.topLanguages.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topMood = Array.from(profile.topMoods.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  const parts: string[] = [];
  if (topMood) parts.push(topMood.charAt(0).toUpperCase() + topMood.slice(1));
  if (topLang) {
    parts.push(
      topLang === 'k-pop' ? 'K-Pop' : topLang.charAt(0).toUpperCase() + topLang.slice(1)
    );
  }
  return parts.join(' · ');
}
