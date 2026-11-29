import { computeInsights, EXPECTED_COMMENTS_PER_1000, type Genre, type Market, type PostInput, type PostKind } from '@bidbrief/domain';
import { measureCreator, type Client, type CreatorRow } from '@bidbrief/infra';

/**
 * Posts and comment samples for the demo creators.
 *
 * WHY THIS EXISTS: the marketplace measures a creator's views and engagement from their recent
 * posts. In production those come from the platform after the creator has connected their
 * account. The demo creators are invented, so their posts are invented here, written into the same
 * tables a platform sync would fill. From there on nothing is simulated: the measurement, the
 * score and the price are computed from these rows by the real code, and a tester can change any
 * of them in the app.
 *
 * The posts are generated so that what is measured from them equals the figures each creator was
 * seeded with (typical views, engagement rate). That keeps the seeded offers and the worked example
 * in the README consistent. A few accounts are given a recognisable problem on purpose, so every
 * part of the audience quality view has something to show.
 *
 * Same result on every run: every choice comes from a generator seeded with the creator's handle.
 */

const DAY = 86_400_000;

type Trait = 'hidden_all' | 'hidden_some' | 'bots' | 'viral' | 'pod' | 'sponsored_dips' | 'few' | 'erratic';

/** The accounts that are not simply healthy. */
const TRAITS: Record<string, Trait> = {
  clarameier: 'hidden_all',
  annawolf: 'hidden_some',
  jakefield: 'bots',
  devonbrooks: 'viral',
  harrywhitlock: 'viral',
  emrecelik: 'pod',
  idafischer: 'sponsored_dips',
  tomhaas: 'few',
  wyattcole: 'erratic',
  kofimensah: 'erratic',
};

const KINDS: Record<Genre, PostKind[]> = {
  beauty: ['review', 'tutorial', 'review', 'lifestyle'],
  fashion: ['lifestyle', 'review', 'lifestyle', 'tutorial'],
  finance: ['tutorial', 'review', 'tutorial'],
  tech: ['review', 'review', 'tutorial'],
  fitness: ['tutorial', 'lifestyle', 'tutorial'],
  food: ['tutorial', 'review', 'tutorial', 'lifestyle'],
  gaming: ['review', 'comedy', 'other'],
  lifestyle: ['lifestyle', 'lifestyle', 'other'],
  travel: ['lifestyle', 'other', 'lifestyle'],
  music: ['music', 'music', 'other'],
  comedy: ['comedy', 'comedy', 'comedy', 'other'],
};

type Topic = 'beauty' | 'food' | 'fitness' | 'tech' | 'life' | 'fun';
const TOPIC: Record<Genre, Topic> = {
  beauty: 'beauty', fashion: 'beauty', food: 'food', fitness: 'fitness', tech: 'tech', gaming: 'tech', finance: 'tech',
  lifestyle: 'life', travel: 'life', music: 'fun', comedy: 'fun',
};
type Language = 'de' | 'en' | 'fr';
const LANGUAGE: Record<Market, Language> = { DE: 'de', FR: 'fr', UK: 'en', US: 'en' };

/**
 * Comments with something in them. A comment is one opening line, often followed by a second line
 * from the same topic, so a creator's sample does not repeat itself.
 */
// prettier-ignore
const TALK: Record<Language, Record<Topic, [first: string[], second: string[]]>> = {
  de: {
    beauty: [[
      'Hab das seit zwei Wochen im Bad stehen und meine Haut ist deutlich ruhiger.', 'Endlich zeigt mal jemand die Textur und nicht nur die Verpackung.',
      'Bei mir hat das leider gepillt, sobald ich Sonnencreme drüber hatte.', 'Ich hab Mischhaut und trau mich an sowas nie ran.',
      'Der Mantel sitzt bei dir an den Schultern so gut, welche Größe ist das?', 'Hab mir die Farbe nach deinem letzten Video geholt und bereue nichts.',
      'Ich finde es gut, dass du auch sagst, was dir nicht gefällt.', 'Das ist genau die Routine, die ich morgens schaffe.',
      'Meine Schwester schwört auf das Zeug, ich war bisher skeptisch.', 'Nach drei Tagen kann man ja eigentlich noch nichts sagen, oder?',
      'Ich trage das seit dem Sommer fast jeden Tag ins Büro.', 'Bei empfindlicher Haut würde ich mit dem Duftstoff aufpassen.',
    ], [
      'Wo hast du das gekauft?', 'Machst du nach einem Monat ein Update?', 'Geht das auch bei trockener Haut?', 'Wie fällt das von der Größe aus?',
      'Was nimmst du darunter?', 'Gibt es das auch ohne Parfum?', 'Der Preis ist allerdings sportlich.', 'Danke für die ehrliche Meinung.',
    ]],
    food: [[
      'Hab das gestern nachgekocht und die Kinder haben tatsächlich alles gegessen.', 'Bei mir ist die Soße viel zu flüssig geworden.',
      'Ich nehme statt Sahne immer Hafercreme, klappt genauso.', 'So hat das meine Oma auch gemacht, nur mit mehr Butter.',
      'Endlich ein Rezept, für das ich nicht zwölf Töpfe brauche.', 'Der Kaffee riecht bis hierher, glaube ich.',
      'Ich wusste nicht, dass man den Teig über Nacht stehen lassen kann.', 'Das mit dem Nudelwasser war der Tipp, der mir gefehlt hat.',
      'Hab es mit Kichererbsen probiert, war auch gut.', 'Wir machen das jetzt jeden Sonntag.',
    ], [
      'Wie lange muss das in den Ofen?', 'Kann man das einfrieren?', 'Welche Pfanne ist das?', 'Geht das auch vegan?', 'Wie viel Salz nimmst du?', 'Danke fürs Zeigen.',
    ]],
    fitness: [[
      'Mache die Übung seit einer Woche und merke meinen Rücken schon.', 'Endlich erklärt jemand, wo man das spüren soll.',
      'Ich komme bei der dritten Wiederholung immer ins Hohlkreuz.', 'Hab mit deinem Anfängerplan angefangen und bin bei Woche vier.',
      'Mein Physio hat mir genau das gleiche gezeigt.', 'Zehn Minuten klingen wenig, aber ich war danach fertig.',
      'Ich trainiere zu Hause ohne Geräte, das passt perfekt.', 'Bei mir knackt das Knie dabei, ist das normal?',
      'Habe das heute vor der Arbeit geschafft, bin stolz.', 'Die Variante mit dem Band ist viel angenehmer.',
    ], [
      'Wie oft pro Woche machst du das?', 'Gibt es eine leichtere Variante?', 'Welches Gewicht nimmst du da?', 'Wie lange hältst du die Position?', 'Machst du dazu noch ein Video?', 'Danke für die Erklärung.',
    ]],
    tech: [[
      'Hab das Gerät seit einem Monat und der Akku hält bei mir keine zwei Tage.', 'Endlich ein Test, der auch die Nachteile nennt.',
      'Ich nutze die App seit Januar und habe zum ersten Mal einen Überblick.', 'Bei mir ist die Verbindung ständig abgebrochen.',
      'Für den Preis hätte ich mehr erwartet, ehrlich gesagt.', 'Das Spiel hat mich das ganze Wochenende gekostet.',
      'Der Vergleich mit dem Vorgänger hat mir die Entscheidung abgenommen.', 'Ich hab mein Sparziel damit zwei Monate früher erreicht.',
      'Die Steuerung fand ich am Anfang furchtbar, dann ging es.', 'Hab es nach deinem Video zurückgeschickt, danke dafür.',
    ], [
      'Lohnt sich das Upgrade vom alten Modell?', 'Gibt es das auch für Android?', 'Wie laut ist das im Betrieb?', 'Kostet das monatlich etwas?', 'Wie lange hast du dafür gebraucht?', 'Machst du einen Langzeittest?',
    ]],
    life: [[
      'Wir waren letzten Herbst dort und es hat drei Tage geregnet, trotzdem schön.', 'Das ist von München aus wirklich nur zwei Stunden?',
      'Ich wohne seit Jahren hier und kannte die Ecke nicht.', 'Der Nachtzug steht seit Ewigkeiten auf meiner Liste.',
      'So sieht mein Sonntag auch aus, nur unordentlicher.', 'Hab die Route gespeichert für nächsten Sommer.',
      'Meine Monstera sieht nach dem Umtopfen aus wie deine vorher.', 'Ich mag, dass du auch die Kosten dazuschreibst.',
      'Mit Kindern wäre mir der Aufstieg zu lang, glaube ich.', 'Das Café habe ich nach deinem Video besucht, es war voll.',
    ], [
      'Wo habt ihr übernachtet?', 'Was hat das insgesamt gekostet?', 'Geht das auch ohne Auto?', 'Wie viele Tage braucht man dafür?', 'Wann ist die beste Zeit dafür?', 'Danke für den Tipp.',
    ]],
    fun: [[
      'Ich hab das meinem Chef gezeigt und er hat nicht gelacht.', 'Der Refrain geht mir seit gestern nicht mehr aus dem Kopf.',
      'Genau so läuft jedes Meeting bei uns ab.', 'Hab den Song direkt in meine Playlist gepackt.',
      'Ich musste das dreimal schauen, bis ich den Witz kapiert habe.', 'Die Akustikversion gefällt mir fast besser als das Original.',
      'Mein Mitbewohner klingt genau so, wenn er verliert.', 'Wann spielst du mal in Leipzig?',
    ], [
      'Wann kommt das auf Spotify?', 'Gibt es davon einen zweiten Teil?', 'Wie heißt das Lied?', 'Machst du das auch live?',
    ]],
  },
  en: {
    beauty: [[
      'I have been using this for two weeks and my skin is so much calmer.', 'Finally someone shows the texture and not just the bottle.',
      'It pilled on me the second I put sunscreen over it.', 'I have combination skin and never know if this kind of thing is for me.',
      'That coat sits so well on your shoulders, what size did you get?', 'Bought the shade after your last video and I do not regret it.',
      'I like that you say what you did not like about it too.', 'This is the only routine I can actually manage before work.',
      'My sister swears by it but I was not convinced until now.', 'Three days seems early to judge, will you keep going?',
      'The drugstore one you showed last month is still my favourite.', 'Careful with the fragrance if your skin is reactive.',
    ], [
      'Where did you get it?', 'Will you do an update after a month?', 'Would it work on dry skin?', 'Does it run small?', 'What do you use underneath?',
      'Is there a fragrance free version?', 'The price is a bit much though.', 'Thanks for being honest about it.',
    ]],
    food: [[
      'Made this last night and there were no leftovers at all.', 'My sauce came out way too thin, not sure what I did wrong.',
      'I swap the cream for oat cream and it works just as well.', 'This is how my grandmother made it, only with more butter.',
      'Finally a recipe that does not need every pan I own.', 'I did not know you could leave the dough overnight.',
      'The pasta water trick is the thing I was missing.', 'Tried it with chickpeas instead and it was still good.',
      'We have made this three Sundays in a row now.', 'That brisket bark looks unreal, how long was the cook?',
    ], [
      'How long does it need in the oven?', 'Does it freeze well?', 'Which pan is that?', 'Could I make it vegan?', 'How much salt do you use?', 'Thanks for showing the whole thing.',
    ]],
    fitness: [[
      'Been doing this for a week and my lower back already feels different.', 'Finally someone explains where you are supposed to feel it.',
      'I always arch my back by the third rep, any cue for that?', 'Started your beginner plan and I am on week four.',
      'My physio showed me the exact same thing.', 'Ten minutes sounds like nothing but I was done afterwards.',
      'I train at home with no equipment so this is perfect.', 'My knee clicks when I do this, is that normal?',
      'Got this done before work today and I am proud of it.', 'The banded version is so much kinder on my hips.',
    ], [
      'How many times a week do you do it?', 'Is there an easier version?', 'What weight are you using there?', 'How long do you hold it?', 'Can you film the warm up too?', 'Thanks for explaining it properly.',
    ]],
    tech: [[
      'I have had it for a month and the battery barely lasts two days.', 'Finally a review that talks about the downsides too.',
      'Been using the app since January and it is the first time I have an overview.', 'Mine kept dropping the connection so I sent it back.',
      'For that price I expected more, honestly.', 'This game ate my entire weekend.',
      'The comparison with the old model made the decision for me.', 'Hit my savings goal two months early with this.',
      'The controls felt awful for the first hour and then it clicked.', 'I returned mine after your video so thank you.',
    ], [
      'Is it worth upgrading from the last one?', 'Is there an Android version?', 'How loud is it when it runs?', 'Is there a monthly fee?', 'How long did that run take you?', 'Will you do a long term review?',
    ]],
    life: [[
      'We were there last autumn and it rained for three days, still worth it.', 'I have lived here for years and never knew about that spot.',
      'That night ferry has been on my list forever.', 'This is what my Sunday looks like too, only messier.',
      'Saved the route for next summer.', 'I like that you put the costs in the caption.',
      'With kids that climb would be too long for us I think.', 'Went to that cafe after your video and it was packed.',
      'The dog in the passenger seat is doing most of the work here.', 'Did the same trail in May and there was still snow on top.',
    ], [
      'Where did you stay?', 'What did it all cost in the end?', 'Can you do it without a car?', 'How many days do you need?', 'When is the best time to go?', 'Thanks for the tip.',
    ]],
    fun: [[
      'I showed this to my manager and he did not laugh.', 'That chorus has been stuck in my head since yesterday.',
      'This is exactly how every meeting goes at my job.', 'Added the song to my playlist straight away.',
      'Had to watch it three times before I got the joke.', 'I think I like the acoustic version more than the original.',
      'My flatmate sounds exactly like this when he loses.', 'When are you playing in Manchester?',
    ], [
      'When is it out on Spotify?', 'Is there a part two coming?', 'What is the song called?', 'Do you ever do this live?',
    ]],
  },
  fr: {
    beauty: [[
      'Je l’utilise depuis deux semaines et ma peau est beaucoup plus calme.', 'Enfin quelqu’un qui montre la texture et pas seulement le flacon.',
      'Chez moi ça peluche dès que je mets la crème solaire.', 'J’ai la peau mixte et je ne sais jamais si c’est pour moi.',
      'Ce manteau tombe tellement bien sur toi, tu as pris quelle taille ?', 'J’aime bien que tu dises aussi ce qui ne te plaît pas.',
      'Ma pharmacienne m’a conseillé exactement la même chose.', 'Trois jours c’est un peu tôt pour juger, non ?',
    ], [
      'Tu l’as trouvé où ?', 'Tu feras un bilan dans un mois ?', 'Ça marche sur peau sèche ?', 'Ça taille comment ?', 'Le prix pique un peu quand même.', 'Merci pour ton avis honnête.',
    ]],
    food: [[
      'Je l’ai refait hier soir et il ne restait plus rien.', 'Ma sauce était beaucoup trop liquide, je ne sais pas pourquoi.',
      'Ma grand-mère le faisait pareil, avec plus de beurre.', 'Enfin une recette qui ne demande pas dix casseroles.',
      'Je ne savais pas qu’on pouvait laisser la pâte toute la nuit.', 'J’ai essayé avec des pois chiches et c’était très bon aussi.',
      'On le fait tous les dimanches maintenant.', 'Le coup de l’eau des pâtes, c’est ce qui me manquait.',
    ], [
      'Combien de temps au four ?', 'Ça se congèle bien ?', 'C’est quelle poêle ?', 'On peut le faire sans lactose ?', 'Tu mets combien de sel ?', 'Merci pour la recette.',
    ]],
    fitness: [[
      'Je fais cet exercice depuis une semaine et mon dos va déjà mieux.', 'Enfin quelqu’un qui explique où on doit le sentir.',
      'Mon kiné m’a montré exactement la même chose.', 'Dix minutes ça paraît peu mais j’étais lessivée après.',
      'Je m’entraîne à la maison sans matériel donc c’est parfait.', 'J’ai commencé ton programme débutant, j’en suis à la semaine quatre.',
    ], [
      'Tu le fais combien de fois par semaine ?', 'Il existe une version plus facile ?', 'Tu prends quel poids ?', 'Merci pour les explications.',
    ]],
    tech: [[
      'Je l’ai depuis un mois et la batterie tient à peine deux jours.', 'Enfin un test qui parle aussi des défauts.',
      'Pour ce prix je m’attendais à mieux, honnêtement.', 'Ce jeu m’a pris tout mon week-end.',
      'La comparaison avec l’ancien modèle m’a aidé à choisir.', 'J’ai réparé ma vieille console grâce à ta vidéo.',
    ], [
      'Ça vaut le coup de changer ?', 'Il existe sur Android ?', 'Il y a un abonnement ?', 'Tu feras un test longue durée ?',
    ]],
    life: [[
      'On y était à l’automne et il a plu trois jours, c’était beau quand même.', 'J’habite ici depuis des années et je ne connaissais pas ce coin.',
      'Ce train de nuit est sur ma liste depuis toujours.', 'J’ai enregistré l’itinéraire pour l’été prochain.',
      'J’aime bien que tu indiques aussi les prix.', 'Je suis allée dans ce café après ta vidéo, c’était plein.',
    ], [
      'Vous avez dormi où ?', 'Ça vous a coûté combien au total ?', 'On peut y aller sans voiture ?', 'Merci pour l’adresse.',
    ]],
    fun: [[
      'J’ai montré ça à mon chef et il n’a pas ri.', 'Le refrain me reste dans la tête depuis hier.',
      'C’est exactement comme ça que se passent nos réunions.', 'J’ai ajouté le morceau à ma playlist tout de suite.',
      'J’ai dû regarder trois fois pour comprendre la blague.', 'Tu joues quand à Lyon ?',
    ], [
      'Ça sort quand sur Spotify ?', 'Il y aura une suite ?', 'C’est quoi le titre ?', 'Tu fais ça en concert aussi ?',
    ]],
  },
};

// prettier-ignore
const SHORT: Record<Language, string[]> = {
  de: ['haha genau', 'Teil 2?', 'zu gut 😂', 'ich auch', 'gespeichert', 'wie bitte 😅', 'probier ich', 'so wahr', 'welche Größe?', 'danke dir', 'brauch ich', 'ohne Worte', 'jedes Mal 😂', 'direkt bestellt', 'nächstes Mal', 'haha nein'],
  en: ['haha same', 'part two?', 'too real 😂', 'me too', 'saved', 'wait what', 'need this', 'so true', 'what size?', 'thank you', 'trying this', 'no words', 'every time 😂', 'ordered it', 'crying 😭', 'not me'],
  fr: ['haha pareil', 'la suite ?', 'trop vrai 😂', 'moi aussi', 'enregistré', 'attends quoi', 'je veux', 'tellement vrai', 'quelle taille ?', 'merci beaucoup', 'je teste', 'sans commentaire', 'toujours pareil 😂', 'commandé', 'je pleure 😭', 'pas moi'],
};
const EMOJI = ['😍😍😍', '🔥🔥', '😂😂😂', '❤️', '👏👏', '🙌', '😭😭', '✨✨✨', '💯', '🤤', '😮', '👀', '💚💚', '🥹', '🔥🔥🔥🔥', '😅'];
// prettier-ignore
const STOCK: Record<Language, string[]> = {
  de: ['Mega!', 'so schön 😍', 'Wunderschön', 'Toll!!', 'Hammer 🔥', 'Super', 'Liebe es ❤️', 'Top 👌', 'Stark', 'Sehr schön'],
  en: ['Love it!', 'Amazing 😍', 'Nice!', 'So pretty', 'Gorgeous ✨', 'Wow', 'Great video', 'Obsessed', 'Stunning 🔥', 'Love this ❤️'],
  fr: ['Trop beau 😍', 'J’adore !', 'Magnifique', 'Génial', 'Superbe ✨', 'Bravo 👏', 'Sublime', 'Incroyable', 'Parfait', 'Canon 🔥'],
};
/** What a bought comment section looks like: the same lines, self-promotion and tag chains. */
const BOT_REPEATS = ['Great content keep it up bro', 'Wow this is so amazing dear', 'Nice picture love from here'];
const BOT_SPAM = ['Follow me for daily travel pics 🔥', 'DM me for collab 💰', 'Check my page for free followers', 'Promo code in my bio 🎁', '@lena.k @marco_88 @tina.xo @dave'];

// prettier-ignore
const NAME_PARTS: Record<Language, string[]> = {
  de: ['lena', 'jonas', 'mia', 'felix', 'hannah', 'tim', 'lea', 'max', 'sophie', 'nico', 'marie', 'paul', 'emma', 'ben', 'lisa', 'jan', 'nina', 'moritz', 'clara', 'tobi', 'anna', 'luca', 'kathi', 'basti'],
  en: ['emma', 'jack', 'chloe', 'ryan', 'zoe', 'liam', 'ava', 'noah', 'megan', 'josh', 'ella', 'kyle', 'ruby', 'sam', 'hazel', 'drew', 'ivy', 'cole', 'tess', 'omar', 'nia', 'theo', 'priya', 'dan'],
  fr: ['camille', 'lucas', 'manon', 'hugo', 'lea', 'theo', 'chloe', 'jules', 'emma', 'louis', 'ines', 'nathan', 'sarah', 'tom', 'clara', 'enzo', 'julie', 'maxime', 'zoe', 'adrien'],
};
const NAME_ENDS = ['', '.x', '_', '.kocht', '.fit', '.reads', '_official', '.daily', 'xo', '.home', '_on_tour', '.jpg', '92', '_07', '.mp3', '2k'];

export interface InsightSeedSummary {
  posts: number;
  comments: number;
  /** Creators whose figures are measured after seeding. */
  measured: number;
}

/**
 * Writes posts and comments for every creator, measures each one and updates the rows in
 * `creators` in place, so the offers seeded afterwards are priced from measured figures.
 */
export async function seedInsights(client: Client, creators: CreatorRow[], now: number): Promise<InsightSeedSummary> {
  const summary: InsightSeedSummary = { posts: 0, comments: 0, measured: 0 };
  const asOf = new Date(now);

  for (const creator of creators) {
    const posts = generatePosts(creator, now);
    for (const post of posts) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO creator_posts (creator_id, posted_at, kind, caption, views, likes, comments_count, shares, duration_seconds, is_sponsored, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $2) RETURNING id`,
        [creator.id, post.postedAt, post.kind, post.caption, post.views, post.likes, post.commentsCount, post.shares, post.durationSeconds, post.isSponsored],
      );
      const postId = rows[0]?.id as string;
      if (post.comments.length > 0) {
        await client.query(
          `INSERT INTO post_comments (post_id, author_handle, author_followers, text, posted_at)
           SELECT $1, * FROM unnest($2::text[], $3::int[], $4::text[], $5::timestamptz[])`,
          [postId, post.comments.map((c) => c.authorHandle), post.comments.map((c) => c.authorFollowers), post.comments.map((c) => c.text), post.comments.map((c) => c.postedAt)],
        );
      }
      summary.posts += 1;
      summary.comments += post.comments.length;
    }

    const measured = await measureCreator(client, creator, asOf);
    // The caller holds these rows and prices the seeded offers from them.
    Object.assign(creator, measured.creator);
    if (measured.insights.enough) summary.measured += 1;
  }
  return summary;
}

interface SeedPost extends Omit<PostInput, 'id' | 'comments' | 'postedAt'> {
  postedAt: Date;
  caption: string;
  durationSeconds: number;
  comments: { authorHandle: string; authorFollowers: number | null; text: string; postedAt: Date }[];
}

/** Exported for the tests: the posts of one creator, before they are stored. */
export function generatePosts(creator: CreatorRow, now: number): SeedPost[] {
  const random = generator(`posts:${creator.handle}`);
  const trait: Trait | undefined = TRAITS[creator.handle];
  const instagram = creator.platform === 'instagram';
  const language = LANGUAGE[creator.audience_country];
  const count = trait === 'few' ? 5 : 12 + Math.floor(random() * 19);
  const spreadSigma = trait === 'erratic' ? 0.85 : 0.3 + random() * 0.15;
  const kinds = creator.genres.flatMap((genre, index) => (index === 0 ? [...KINDS[genre], ...KINDS[genre]] : KINDS[genre]));
  const sponsoredCount = creator.followers >= 30_000 && trait !== 'few' ? 2 + Math.floor(random() * 3) : creator.followers >= 12_000 ? 2 : 0;
  const sponsoredAt = new Set(shuffle([...Array(count).keys()], random).slice(0, sponsoredCount));
  const viralAt = trait === 'viral' ? 2 + Math.floor(random() * Math.max(1, count - 6)) : -1;

  // When and how far each post travelled, relative to the creator's usual.
  const drafts = [...Array(count).keys()].map((index) => {
    const age = ((index + 0.2 + random() * 0.6) / count) * 86 * DAY + 6 * 3_600_000;
    let multiple = Math.exp(normal(random) * spreadSigma);
    if (sponsoredAt.has(index)) multiple *= trait === 'sponsored_dips' ? 0.55 : 0.85 + random() * 0.25;
    return { postedAt: new Date(now - age), multiple, kind: kinds[Math.floor(random() * kinds.length)] as PostKind, isSponsored: sponsoredAt.has(index) };
  });

  // The outlier sits at the top whatever its exact size, so it is placed there before the median is taken.
  if (viralAt >= 0 && drafts[viralAt]) (drafts[viralAt] as { multiple: number }).multiple = 1e6;
  // Scale so that the recency-weighted median is the creator's seeded figure.
  const weightedMedian = medianOf(drafts.map((draft) => ({ value: draft.multiple, weight: 0.5 ** ((now - draft.postedAt.getTime()) / DAY / 45) })));
  const captions = shuffle(captionsFor(creator.genres[0] as Genre), random);

  const posts: SeedPost[] = drafts.map((draft, index) => {
    const viral = index === viralAt;
    const views = Math.max(1, Math.round(creator.avg_views * (viral ? 6 + random() * 5 : draft.multiple / weightedMedian)));
    const perThousand = EXPECTED_COMMENTS_PER_1000[draft.kind] * (trait === 'bots' ? 2.4 : 0.9 + random() * 0.9) * (viral ? 0.5 : 1);
    const commentsCount = Math.max(trait === 'few' ? 2 : 6, Math.round((views / 1000) * perThousand));
    const rate = creator.engagement_rate * Math.exp(normal(random) * 0.18);
    const interactions = Math.round(views * rate);
    const shares = instagram ? null : Math.round(interactions * (0.06 + random() * 0.08));
    const likes = Math.max(0, interactions - commentsCount - (shares ?? 0));
    const hidden = trait === 'hidden_all' || (trait === 'hidden_some' && index % 5 < 2);
    return {
      postedAt: draft.postedAt,
      kind: draft.kind,
      caption: captions[index % captions.length] as string,
      views,
      likes: hidden ? null : likes,
      commentsCount,
      shares,
      isSponsored: draft.isSponsored,
      durationSeconds: 12 + Math.floor(random() * 50),
      comments: [],
    };
  });

  writeComments(posts, creator, trait, language, random, now);
  if (trait !== 'few') calibrateEngagement(posts, creator, now);
  return posts.sort((a, b) => a.postedAt.getTime() - b.postedAt.getTime());
}

/**
 * Nudges likes (or, where likes are hidden everywhere, comments) until the engagement rate the
 * real measurement reports equals the creator's seeded rate.
 */
function calibrateEngagement(posts: SeedPost[], creator: CreatorRow, now: number): void {
  const subject = { platform: creator.platform, followers: creator.followers, audienceCountry: creator.audience_country };
  const allHidden = posts.every((post) => post.likes === null);
  for (let round = 0; round < 12; round += 1) {
    const measured = computeInsights(subject, posts.map(asInput), now).engagementRate;
    if (Math.abs(measured - creator.engagement_rate) < 0.0004 || measured === 0) return;
    const factor = creator.engagement_rate / measured;
    for (const post of posts) {
      if (allHidden) post.commentsCount = Math.max(post.comments.length, Math.round(post.commentsCount * factor));
      else if (post.likes !== null) {
        // Likes carry the correction for the other signals too, so they move a little further.
        const others = post.commentsCount + (post.shares ?? 0);
        post.likes = Math.max(0, Math.round((post.likes + others) * factor - others));
      }
    }
  }
}

function asInput(post: SeedPost, index: number): PostInput {
  return { ...post, id: `p${index}`, comments: post.comments.map((comment, i) => ({ ...comment, id: `p${index}c${i}` })) };
}

function writeComments(posts: SeedPost[], creator: CreatorRow, trait: Trait | undefined, language: Language, random: () => number, now: number): void {
  const topic = TOPIC[creator.genres[0] as Genre];
  const [firsts, seconds] = TALK[language][topic];
  const used = new Set<string>();
  const pod = trait === 'pod' ? [...Array(5).keys()].map(() => handleFor(language, random)) : [];
  const light = (kind: PostKind): boolean => EXPECTED_COMMENTS_PER_1000[kind] < 1.5;

  const talk = (): string | null => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const first = firsts[Math.floor(random() * firsts.length)] as string;
      const text = random() < 0.4 ? first : `${first} ${seconds[Math.floor(random() * seconds.length)] as string}`;
      if (!used.has(text)) {
        used.add(text);
        return text;
      }
    }
    return null;
  };

  for (const post of posts) {
    const size = trait === 'bots' ? 10 + Math.floor(random() * 3) : trait === 'few' ? 2 : 5 + Math.floor(random() * 4);
    const start = post.postedAt.getTime();
    for (let index = 0; index < Math.min(size, post.commentsCount); index += 1) {
      const roll = random();
      let text: string;
      let followers: number | null = random() < 0.15 ? null : Math.round(Math.exp(4 + random() * 4));
      let handle = handleFor(language, random);
      // Bought comments land together, minutes after the post. Real ones trickle in for days.
      let at = start + (20 + random() * random() * 4000) * 60_000;

      if (trait === 'bots') {
        text =
          roll < 0.33 ? pick(EMOJI, random) : roll < 0.6 ? pick(STOCK.en, random) : roll < 0.82 ? pick(BOT_REPEATS, random) : roll < 0.93 ? pick(BOT_SPAM, random) : (talk() ?? pick(SHORT.en, random));
        if (roll < 0.93) {
          followers = random() < 0.75 ? Math.floor(random() * 8) : followers;
          handle = `${pick(NAME_PARTS.en, random)}${Math.floor(random() * 90000 + 10000)}`;
          at = start + (40 + random() * 4) * 60_000;
        }
      } else if (trait === 'pod' && index < 4 && random() < 0.85) {
        handle = pod[index] as string;
        text = random() < 0.5 ? pick(STOCK[language], random) : pick(SHORT[language], random);
      } else {
        const substantive = light(post.kind) ? 0.34 : 0.58;
        text = roll < substantive ? (talk() ?? pick(SHORT[language], random)) : roll < substantive + 0.24 ? pick(SHORT[language], random) : roll < substantive + 0.35 ? pick(EMOJI, random) : pick(STOCK[language], random);
      }
      post.comments.push({ authorHandle: handle, authorFollowers: followers, text, postedAt: new Date(Math.min(at, now - 60_000)) });
    }
  }
}

function handleFor(language: Language, random: () => number): string {
  const name = pick(NAME_PARTS[language], random);
  const end = pick(NAME_ENDS, random);
  return `${name}${random() < 0.35 ? `.${pick(NAME_PARTS[language], random)}` : ''}${end}${random() < 0.3 ? Math.floor(random() * 99) : ''}`.slice(0, 40);
}

// prettier-ignore
const CAPTIONS: Record<Topic, string[]> = {
  beauty: ['Two weeks with the new serum', 'What I actually use in the morning', 'One coat, three outfits', 'The lip oil everyone asked about', 'Winter skin, day five', 'Three things I would not buy again', 'Get ready with me', 'Honest review, not sponsored', 'How I layer this under sunscreen', 'Shelf tour', 'Flea market finds', 'Before and after, no filter'],
  food: ['One pan, twenty minutes', 'My grandmother would approve', 'Sunday pour-over', 'What I eat before training', 'The sauce that fixes everything', 'Market haul and what became of it', 'Trying the meal deal', 'Dough, the overnight way', 'Leftovers, round two', 'Brisket, twelve hours', 'Three ingredients', 'Cold brew, zero effort'],
  fitness: ['Ten minutes before coffee', 'Fix your hip hinge', 'Week four of the beginner plan', 'Mobility for desk days', 'What I do on rest days', 'The cue that changed my squat', 'Morning run, bad weather', 'Three stretches for runners', 'Full session, no equipment', 'Form check', 'Recovery routine', 'Pilates at home'],
  tech: ['One month with these earbuds', 'First hour, honest impressions', 'I set a savings goal, here is week one', 'Is the upgrade worth it?', 'Repairing a console from 1998', 'Tools I kept after a year', 'This run took 400 attempts', 'What nobody tells you about this app', 'Unboxing, then the catch', 'Budget setup tour', 'The setting you should change', 'Side project update'],
  life: ['A weekend for under 150', 'Night train to somewhere', 'Forty plants, one windowsill', 'Sunday, slowly', 'Two hours from the city', 'What it cost', 'The ferry nobody takes', 'Van morning', 'Small town, big lunch', 'Trail report', 'Capsule wardrobe check', 'Home tour, the honest one'],
  fun: ['New song, first take', 'Every meeting, ever', 'I wrote a song about your comment', 'Losing, again', 'Acoustic version', 'When the printer wins', 'Crate digging', 'Monday, a musical', 'One take, no edits', 'The bass line you asked for', 'Soundtrack on a cheap keyboard', 'Rehearsal room'],
};

function captionsFor(genre: Genre): string[] {
  return CAPTIONS[TOPIC[genre]];
}

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

function medianOf(items: { value: number; weight: number }[]): number {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, item) => sum + item.weight, 0);
  let running = 0;
  for (const item of sorted) {
    running += item.weight;
    if (running >= total / 2) return item.value;
  }
  return 1;
}

/** A standard normal draw (Box-Muller). */
function normal(random: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(random(), 1e-9))) * Math.cos(2 * Math.PI * random());
}

/** The same small generator the rest of the seed uses (mulberry32), seeded from a text. */
function generator(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}
