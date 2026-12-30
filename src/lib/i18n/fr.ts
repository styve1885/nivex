import {
  CANCEL_WINDOW_HOURS, CYCLE_MAX_WEEKS, FIRST_FREE_MIN_MINUTES, PHONE, PHONE_HREF, SERIES_CYCLES,
  SERIES_NOTICE_DAYS, SUBSCRIBER_HOURLY_DISCOUNT_CENTS, TERM_SERIES, CALL_FIRST,
} from "../brand";
import { formatMoney, minutesToText } from "../time";

/* Ce qu'un abonné paie de moins par heure, depuis la constante. */
const HOURLY_DISCOUNT = formatMoney(SUBSCRIBER_HOURLY_DISCOUNT_CENTS, "CAD", "fr");
/* La durée qui ouvre droit au prix de la première séance, depuis la
   constante que le moteur applique. */
const FIRST_FREE_MIN = minutesToText(FIRST_FREE_MIN_MINUTES, "fr");

/**
 * Un document légal : des sections de prose, chacune pouvant se clore sur une liste.
 * `offer` marque une section qui ne vaut que tant que la première séance a
 * son prix d'accueil : elle disparaît avec l'offre.
 */
export type LegalSection = { title: string; body: string[]; list?: string[]; offer?: boolean };
export type LegalDoc = { eyebrow: string; title: string; lede: string; sections: LegalSection[] };

/*
 * Politique de confidentialité et conditions d'utilisation.
 *
 * Les accolades sont des substitutions, remplies à l'affichage par
 * `LegalDocument` à partir des réglages en vigueur : {email}, {phone}, {neq},
 * {site}, {zone}, {rate}, {entry}, {min}, {step}, {lead}, {cancel}, {horizon}. Leur
 * nom ne porte que des lettres. Écrire un taux ou un délai en toutes lettres
 * ici, c'est écrire un texte qui mentira le jour où Styve le changera depuis
 * son espace.
 */
const privacy: LegalDoc = {
  eyebrow: "Vie privée",
  title: "Ce que nous savons de vous.",
  lede:
    "NIVEX recueille de quoi vous joindre, de quoi vous trouver et de quoi préparer votre séance, ainsi que quelques mesures techniques décrites plus bas. Aucune de ces informations ne se revend, ne se loue, ni ne se troque. Voici le détail, sans détour.",
  sections: [
    {
      title: "Qui répond de vos renseignements",
      body: [
        "NIVEX est un service de repassage à domicile exploité par Styve, à Longueuil, au Québec, immatriculé au registre des entreprises du Québec sous le numéro {neq}. C'est aussi la personne responsable de la protection des renseignements personnels au sens de la loi québécoise, et la seule à avoir accès à ce que ce site recueille.",
        "Pour une question, une demande d'accès ou une plainte, écrivez à {email} ou appelez le {phone}.",
      ],
    },
    {
      title: "Ce que nous recueillons",
      body: [
        "Ce que vous nous donnez vous-même, au moment où vous le donnez, et quelques mesures techniques, décrites une à une ci-dessous. Ce site n'achète aucune donnée à qui que ce soit, et les témoins publicitaires de Google n'y sont déposés qu'avec votre accord.",
      ],
      list: [
        "Réservation — votre nom, votre courriel, votre téléphone, l'adresse de la séance (rue, ville, code postal), la séance et les pièces à l'unité choisies, le créneau retenu, votre réponse à la question de la planche à repasser, et les précisions que vous écrivez vous-même.",
        "Abonnement — les mêmes renseignements qu'une réservation, plus la formule choisie, le jour et l'heure de vos visites, les visites effectuées et les cycles réglés.",
        "Facture — votre nom, votre adresse, votre courriel et votre téléphone tels qu'ils figurent sur la facture, les séances facturées, le montant, la date d'envoi, et la date et le mode de votre paiement.",
        "Paiements — pour notre comptabilité, la date, le montant, le mode de paiement (Square, Interac, comptant, carte) et, s'il y a lieu, le pourboire de chaque paiement que vous nous faites, rattachés à votre nom et à votre courriel. Ce registre ne sert qu'à notre comptabilité et ne paraît nulle part sur le site.",
        "Formulaire de contact — votre nom, votre courriel, votre téléphone si vous le donnez, l'objet et le contenu de votre message.",
        "Journal technique — la nature et l'heure des opérations du site\u00a0: une réservation créée, un courriel parti, une erreur survenue. Sans adresse IP, sans identifiant de navigateur, sans empreinte d'appareil.",
        "Mesure de fréquentation — le nombre de pages vues, la page regardée, le site d'où vous arrivez, votre pays et le type d'appareil. Ces données sont agrégées\u00a0: elles disent combien de personnes sont passées, jamais lesquelles. Aucun témoin n'est déposé et aucun identifiant ne vous suit d'une visite à l'autre.",
        "Journal des visites — pour chaque page affichée\u00a0: la date et l'heure, la page et sa langue, le site ou la campagne d'où vous êtes arrivé au début de votre visite, avec l'adresse de provenance telle que votre navigateur la transmet, le prénom inscrit dans le lien de recommandation si vous en avez suivi un, le type d'appareil, et la ville approximative, avec sa région et son pays, que notre hébergeur déduit du réseau. Votre adresse IP n'y est jamais inscrite\u00a0: elle sert à deviner la ville, puis elle est oubliée avec la requête. Pour écarter les robots, le serveur regarde aussi le nom que se donne votre navigateur, s'il est piloté par un programme et le fuseau de son horloge\u202f; il n'en garde rien, sinon la mention «\u00a0robot\u00a0» quand c'en est un. Aucun identifiant ne relie deux lignes entre elles — deux de vos visites y figurent comme deux inconnus. Les pages de l'espace réservé à l'artisan ne sont jamais comptées, ni les liens personnels «\u00a0Gérer ma réservation\u00a0» et «\u00a0Gérer mes visites\u00a0», ni les visites de l'artisan lui-même. Quand vous lancez la vidéo de présentation, le journal le note aussi\u00a0: la date et l'heure, la page et le type d'appareil, sans rien d'autre, avec les mêmes exclusions.",
        "Provenance d'une réservation — à votre première visite, votre navigateur retient pour lui seul l'étiquette de campagne du lien suivi, le prénom inscrit dans un lien de recommandation, le site d'où vous veniez, la page d'arrivée, la date de cette première visite et le nombre de fois que vous êtes revenu\u202f; et, si vous êtes arrivé par une annonce Google, l'identifiant de clic que Google ajoute au lien («\u00a0gclid\u00a0»), le premier reçu. Ces informations restent dans votre navigateur et n'en sortent que si vous réservez\u00a0: elles accompagnent alors votre réservation, pour que nous sachions quel moyen vous a fait connaître la maison. Si vous ne réservez pas, nous n'en savons rien, et vider les données de votre navigateur les efface.",
        "Comment vous nous avez connus — la réponse que vous donnez, si vous le souhaitez, à la question facultative du formulaire de réservation, et le nom de la personne qui vous a recommandé si vous choisissez de l'écrire. Une visite à votre porte ou une carte remise en main propre ne laissent aucune trace technique\u00a0: cette réponse est le seul moyen de le savoir. Elle est proposée d'avance quand vous arrivez par un lien de recommandation ou par le code d'une carte, et vous restez libre de la changer ou de l'effacer.",
        "Collecte et livraison — votre nom, votre courriel, votre téléphone, l'adresse de collecte et de livraison, l'endroit où déposer vos vêtements et vos précisions, les pièces déclarées, les options choisies, les créneaux retenus, puis, à la réception, le numéro de bordereau, les pièces réellement reçues, les défauts constatés et leurs photos, et le paiement. Pour un abonnement collecte, s'y ajoutent la formule, le jour et le créneau des passages, et le paiement de chaque mois.",
        "Code partenaire — le code d'un partenaire de la maison (une boutique, par exemple), si vous le saisissez au formulaire de réservation ou si vous arrivez par son lien. Il relie votre dossier à ce partenaire, sans rien changer au prix. Le partenaire apprend votre prénom et l'initiale de votre nom, et le service réservé, pour le calcul de sa prime\u00a0; jamais votre adresse, votre courriel ni votre téléphone.",
      ],
    },
    {
      title: "À quoi cela sert",
      body: [
        "À chaque renseignement correspond une raison d'être. Si la raison disparaît, le renseignement aussi.",
      ],
      list: [
        "Votre adresse sert à venir chez vous, et à vérifier que vous êtes dans la zone desservie.",
        "Pour la sécurité de notre personnel, l'adresse et l'heure de chaque visite sont communiquées à une personne-ressource désignée, uniquement à cette fin.",
        "Votre courriel et votre téléphone servent à confirmer, à prévenir d'un retard, à vous répondre et, pour une séance à la carte, à vous la rappeler la veille\u202f; un abonné ne reçoit ces rappels que s'il les demande. Le lendemain de votre première séance, votre courriel peut aussi recevoir, une seule fois, un mot de remerciement qui vous invite à laisser un avis sur Google\u202f; répondre à ce courriel suffit pour ne plus en recevoir de ce genre. Si votre numéro est canadien, il reçoit aussi, par texto, la confirmation, tout changement de rendez-vous et les messages que l'artisan vous écrit lui-même, et, quand les rappels sont actifs, le rappel de la veille\u202f; répondez STOP à l'un de ces textos pour ne plus en recevoir. Toute réponse, STOP compris, est transmise en texte au cellulaire de l'artisan, qui peut aussi la relire dans son espace\u202f; le site ne la conserve pas.",
        "La séance et les pièces à l'unité choisies servent à réserver le bon créneau dans l'agenda et à préparer le matériel.",
        "Vos précisions servent à ne pas abîmer une pièce fragile et à savoir comment entrer chez vous.",
        "Le carnet de rendez-vous sert à tenir la comptabilité de l'entreprise et à retrouver une séance passée si elle est contestée.",
        "Le journal des visites et la provenance servent à savoir quel moyen de se faire connaître fonctionne — une carte distribuée dans un quartier, une recommandation, une publication, une recherche — afin de ne pas dépenser au hasard. Ils ne servent jamais à vous démarcher, ni à vous recontacter, ni à vous classer.",
      ],
    },
    {
      title: "Ce que nous ne faisons pas",
      body: [],
      list: [
        "Nous ne vendons, ne louons et n'échangeons aucun renseignement, à personne, à aucun prix.",
        "Nous ne faisons aucune publicité ciblée, et ce site n'héberge aucun pisteur publicitaire.",
        "Nous ne dressons aucun profil et ne prenons aucune décision automatisée à votre sujet.",
        "Nous ne recueillons aucune donnée bancaire\u00a0: le paiement se fait sur place, jamais sur le site.",
      ],
    },
    {
      title: "Qui d'autre y a accès",
      body: [
        "Six fournisseurs, chacun pour une tâche précise. Hormis Google Ads, qui applique ses propres règles aux témoins que vous acceptez, aucun n'a le droit de s'en servir à ses propres fins.",
      ],
      list: [
        "Vercel — héberge le site, le sert à votre navigateur, et en compte la fréquentation de façon agrégée.",
        "Neon — la base de données où vivent les rendez-vous, les collectes, les photos de leurs défauts et les messages.",
        "Google — l'agenda de votre artisan, où votre rendez-vous est inscrit avec votre nom, votre adresse et vos coordonnées, et Gmail, d'où partent la confirmation et l'invitation que vous recevez.",
        "Twilio — achemine les textos que vous recevez (confirmation, rappel, annulation ou changement de rendez-vous, messages que l'artisan vous écrit depuis le numéro de NIVEX) et les avis envoyés à l'artisan, qui portent votre nom, la date du rendez-vous et, selon le cas, la ville ou la formule. Il transmet aussi à l'artisan le texte de vos réponses\u202f; les photos que vous y joindriez restent chez Twilio. L'artisan relit vos échanges, photos comprises, dans son espace, qui les lit chez Twilio sans en garder de copie. Vos appels au numéro de NIVEX passent eux aussi par Twilio, qui les fait sonner sur le cellulaire de l'artisan, où s'affiche votre numéro\u202f; une voix le lui annonce, avec votre nom si vous avez déjà réservé\u202f; après chaque appel, répondu ou non, il reçoit un texto avec les mêmes renseignements. NIVEX peut aussi vous appeler depuis ce numéro : Twilio fait d'abord sonner le cellulaire de l'artisan, puis le vôtre, où s'affiche le numéro de NIVEX. L'espace de l'artisan montre la date et la durée de ces appels, lues chez Twilio. Le site n'en conserve rien, sauf, si vous n'avez jamais réservé, le nom que l'artisan a noté pour votre numéro, effacé deux ans après sa dernière modification. Twilio garde une trace des appels et une copie des messages qu'il achemine.",
        "Google Ads — mesure, sur les pages publiques, les réservations qui suivent nos annonces\u00a0: une page vue, et, quand une réservation est enregistrée, son numéro et son montant, sans votre nom ni vos coordonnées. Avec votre accord seulement, il dépose ses témoins publicitaires (décrits plus bas).",
        "ImprovMX — fait suivre vers la boîte de votre artisan les courriels que vous écrivez à notre adresse du domaine.",
      ],
    },
    {
      title: "Hors du Québec",
      body: [
        "Le site, la base de données, les services Google et Twilio sont hébergés aux États-Unis, et ImprovMX fait suivre les courriels depuis l'étranger. Vos renseignements sortent donc du Québec pour y être conservés, et ils y sont soumis au droit du pays d'accueil — lequel peut, dans certains cas, permettre à ses autorités d'y accéder.",
        "Nous avons retenu des fournisseurs tenus contractuellement à des mesures de protection comparables à celles exigées ici, et nous ne leur confions que ce qui est nécessaire. En réservant ou en nous écrivant par le site, vous consentez à cette communication hors Québec. Si elle vous gêne, appelez-nous\u00a0: nous conviendrons du rendez-vous de vive voix.",
      ],
    },
    {
      title: "Combien de temps nous les gardons",
      body: [],
      list: [
        "Un rendez-vous et ce qui l'accompagne\u00a0: trois ans après la séance. C'est le délai de prescription civile au Québec — celui pendant lequel une séance peut encore être contestée de part et d'autre. Il est ensuite anonymisé\u00a0: votre nom, votre téléphone, votre adresse et vos précisions sont effacés\u202f; restent la date, la durée, les prestations, le montant et la zone, pour la comptabilité. De votre courriel ne reste qu'une empreinte chiffrée, qui ne se relit pas et sert seulement à ne pas accorder deux fois le prix de la première séance.",
        "Un abonnement\u00a0: trois ans après sa dernière visite, pour la même raison, puis il est anonymisé de la même façon.",
        "Une collecte\u00a0: trois ans après la livraison, puis elle est anonymisée de la même façon que le rendez-vous. Les photos des défauts sont supprimées 90\u00a0jours après la livraison. Un abonnement collecte\u00a0: trois ans après son dernier passage, de la même façon.",
        "Le lien avec un partenaire\u00a0: il suit le sort de vos rendez-vous. Anonymisé avec eux, il ne garde que le partenaire, le service et le montant de sa prime.",
        "Une facture\u00a0: six ans après la fin de l'année où elle a été émise, comme l'exigent Revenu Québec et l'Agence du revenu du Canada. Elle garde pendant ce temps le nom, l'adresse et les coordonnées qu'elle porte, même après l'anonymisation du rendez-vous\u202f; elle est ensuite supprimée.",
        "Le registre des paiements\u00a0: six ans après la fin de l'année du paiement, comme une facture, puis il est supprimé.",
        "Un message du formulaire de contact\u00a0: deux ans, après quoi il est supprimé de lui-même, ou plus tôt si vous en demandez la suppression.",
        "Les copies\u00a0: l'événement d'un rendez-vous dans l'agenda de la maison s'efface quand le rendez-vous est anonymisé. Les courriels échangés avec vous — confirmations, rappels, copie de vos messages — restent dans la boîte de courriel de la maison\u202f; nous les supprimons selon les mêmes durées, ou plus tôt si vous le demandez.",
        "Le journal technique\u00a0: douze mois, après quoi ses entrées sont supprimées d'elles-mêmes.",
        "Le journal des visites\u00a0: douze mois, après quoi les entrées sont supprimées d'elles-mêmes.",
        "La provenance jointe à une réservation\u00a0: elle suit le sort de cette réservation. Une réservation anonymisée n'en garde que la famille — l'étiquette de campagne, votre réponse à «\u00a0Comment avez-vous connu NIVEX\u202f?\u00a0», le prénom inscrit dans un lien de recommandation et le nom du site d'où vous veniez —, de quoi compter les sources sans désigner personne. L'identifiant de clic d'une annonce Google est effacé.",
      ],
    },
    {
      title: "Comment c'est protégé",
      body: [],
      list: [
        "Le site n'est servi qu'en HTTPS\u00a0: ce que vous écrivez est chiffré en transit.",
        "Le jeton qui relie le site au compte Google de l'artisan est chiffré en AES-256-GCM avant d'entrer en base.",
        "L'espace artisan exige une authentification Google, et la toute première connexion exige en plus un code d'installation.",
        "Le lien «\u00a0Gérer ma réservation\u00a0» contient un jeton aléatoire propre à votre rendez-vous. Il ne donne accès qu'à celui-là, et à rien d'autre. Le lien «\u00a0Gérer mes visites\u00a0» d'un abonnement fonctionne de la même manière, pour les seules visites de cet abonnement.",
      ],
    },
    {
      title: "Témoins de connexion",
      body: [
        "Le site ne dépose lui-même aucun témoin publicitaire ni de mesure d'audience, et aucun bouton de réseau social. Le comptage des visites se fait sans témoin ni identifiant\u00a0: le journal envoyé au serveur ne permet pas de reconnaître un visiteur d'un passage à l'autre. Ce que votre navigateur garde pour lui-même est décrit plus bas.",
        "Deux témoins existent, et ils ne concernent que l'artisan\u00a0: celui qui maintient sa session ouverte dans son espace, et un témoin temporaire qui protège sa connexion Google contre la fraude. Tous deux expirent d'eux-mêmes.",
        "Témoins publicitaires de Google — pour mesurer les réservations qui suivent nos annonces, les pages publiques chargent la balise de Google Ads. Une bannière vous demande votre accord. Tant que vous n'avez pas cliqué «\u00a0Accepter\u00a0», cette balise ne dépose aucun témoin\u00a0: Google ne reçoit que des signaux sans témoin, sans l'identifiant de clic, qui disent qu'une page a été vue ou qu'une réservation a été enregistrée. Si vous acceptez, Google dépose des témoins publicitaires, qui relient une réservation au clic sur l'annonce, selon ses propres règles. Votre choix se garde dans votre navigateur et se modifie en tout temps par le lien «\u00a0Témoins\u00a0» au pied de chaque page. Ni l'espace de l'artisan ni les liens personnels ne chargent cette balise.",
        "Les polices de caractères sont servies depuis notre propre domaine\u00a0: le seul serveur tiers qu'appelle une page publique est celui de Google, pour la balise décrite ci-dessus.",
        "Votre navigateur retient en revanche deux choses pour lui-même, dans son espace de stockage local\u00a0: la provenance décrite plus haut, qui ne nous parvient que si vous réservez, et, le temps de votre session, la provenance de votre arrivée, qui sert à rapporter chaque page lue à la même source et à ne compter qu'une visite pour plusieurs pages lues\u202f; celle-ci s'efface quand l'onglet se ferme. Il retient aussi votre choix dans la bannière des témoins, et les numéros des réservations déjà signalées à Google Ads, pour ne jamais les signaler deux fois. Rien de cela n'est lisible par un autre site, et vider les données de navigation l'efface.",
      ],
    },
    {
      title: "Vos droits",
      body: [
        "La loi québécoise vous en reconnaît plusieurs, et nous les honorons sans frais, dans les trente jours.",
      ],
      list: [
        "Savoir quels renseignements nous détenons à votre sujet, et en obtenir copie.",
        "Faire corriger ce qui est inexact, incomplet ou équivoque.",
        "Retirer votre consentement, et demander la suppression de ce qui n'est plus nécessaire.",
        "Recevoir dans un format technologique structuré et couramment utilisé les renseignements que vous nous avez fournis.",
        "Porter plainte auprès de la Commission d'accès à l'information du Québec (cai.gouv.qc.ca) si notre réponse ne vous satisfait pas.",
      ],
    },
    {
      title: "En cas d'incident",
      body: [
        "Si un incident de confidentialité présentait un risque de préjudice sérieux, nous en aviserions sans délai les personnes concernées ainsi que la Commission d'accès à l'information, et l'incident serait consigné au registre prévu par la loi.",
      ],
    },
    {
      title: "Si cette page change",
      body: [
        "La date inscrite en haut fait foi. Un changement de fond vous sera signalé à votre prochaine réservation, plutôt que glissé en silence.",
      ],
    },
  ],
};

const terms: LegalDoc = {
  eyebrow: "Conditions",
  title: "Ce sur quoi nous nous engageons.",
  lede:
    "Réserver une séance ou une collecte NIVEX, c'est accepter ce qui suit. C'est court, c'est écrit en français clair, et cela vaut autant pour nous que pour vous.",
  sections: [
    {
      title: "Qui vous accueille",
      body: [
        "NIVEX est un service de repassage à domicile exploité par Styve, à Longueuil, au Québec, immatriculé au registre des entreprises du Québec sous le numéro {neq}. Ces conditions régissent l'usage du site {site}, la réservation en ligne et les séances qui en découlent.",
        "En réservant, vous confirmez avoir au moins dix-huit ans et être en droit de faire traiter les pièces que vous nous présentez.",
      ],
    },
    {
      title: "Le service",
      body: [
        "Un artisan se déplace chez vous avec son matériel professionnel\u00a0: générateur de vapeur, fer, pattemouilles et cintres. Vous fournissez la planche à repasser. Il repasse sur place les pièces que vous lui présentez, puis les remet sur cintres ou pliées.",
        "L'artisan arrive à l'heure du début de la séance.",
        "À domicile, vos vêtements ne quittent pas votre maison\u00a0: tout se fait sur place, devant vous.",
      ],
    },
    {
      title: "Où nous allons",
      body: [
        "{zone}",
        "Le code postal saisi pendant la réservation vous dit immédiatement dans quelle zone vous êtes, et ce que coûte le déplacement s'il y a lieu. En zone C, la séance est retenue à la réservation, puis nous vous appelons pour la confirmer avec les détails du déplacement\u00a0: elle n'est confirmée qu'après cet appel.",
      ],
    },
    {
      title: "Réserver",
      body: [],
      list: [
        "Les créneaux proposés tiennent compte de l'horaire de la maison et des rendez-vous déjà pris. Ce que vous voyez est réservable.",
        "Une séance dure au minimum {min}.",
        "Une réservation se prend au moins {lead} à l'avance, et jusqu'à {horizon} devant.",
        "La confirmation part par courriel dès la réservation, avec l'invitation pour votre agenda et un lien personnel pour gérer le rendez-vous\u202f; si votre numéro est canadien, un texto la double. Vous recevrez un rappel la veille de votre séance. Un abonné reçoit la confirmation de son abonnement, puis un message quand une visite est déplacée, annulée ou remplacée, et quand sa série suivante est posée\u202f; ses rappels, sur demande.",
      ],
    },
    {
      title: "Le prix",
      body: [
        "Une séance dure au minimum {min} et se facture {entry}. Au-delà, le temps s'ajoute par tranche de {step}, au même taux de {rate} l'heure. Les taxes applicables, s'il y a lieu, s'ajoutent à ce montant.",
        "Les pièces à l'unité que vous ajoutez à une séance se facturent au prix de la grille publiée sur la page Tarifs.",
        "L'estimation affichée pendant la réservation est indicative\u00a0: elle découle de ce que vous avez déclaré. Le montant final est établi selon le temps réellement passé, et il vous est confirmé sur place avant que la séance commence. Vous n'êtes jamais engagé sur un montant que vous n'avez pas vu.",
        "Si le travail demandé dépasse ce qui était prévu, nous vous le disons avant de continuer. C'est vous qui décidez de prolonger ou d'en rester là.",
      ],
    },
    {
      title: "Le prix de la première séance",
      offer: true,
      body: [
        `Pour une première réservation d'une séance de ${FIRST_FREE_MIN} ou plus, la séance coûte {first} au lieu de {entry}, appliqués automatiquement à l'estimation. Une seule fois par adresse courriel. Les pièces à l'unité et les frais de déplacement s'ajoutent comme d'habitude. Le prix ne s'échange pas contre de l'argent et ne se cumule avec aucune autre offre.`,
      ],
    },
    {
      title: "Le paiement",
      body: [
        "À la fin de la séance, sur place\u00a0: comptant, virement Interac ou carte. Aucun prépaiement n'est demandé au moment de réserver, et le site ne recueille aucune donnée bancaire.",
        "Un abonnement fait exception sur un seul point\u00a0: chaque cycle se règle à sa première visite, sur place, par les mêmes moyens. Rien n'est jamais payé en ligne.",
      ],
    },
    {
      title: "Annuler ou déplacer",
      body: [
        "Une séance s'annule librement jusqu'à {cancel} avant le rendez-vous, depuis le lien personnel reçu par courriel ou par téléphone au {phone}. Pour la déplacer, appelez-nous dans le même délai\u00a0: nous convenons ensemble d'une autre heure. Rien à payer, rien à justifier.",
        "Une visite d'abonnement s'annule ou se déplace sans frais jusqu'à 23 h 59 la veille, depuis le lien personnel ou par téléphone, sans toucher au reste de la série.",
        "Passé ce délai, appelez-nous au {phone}\u00a0: nous ferons au mieux.",
        "S'il nous faut annuler de notre côté — maladie, panne de matériel, route impraticable —, vous êtes prévenu dès que nous le savons et vous ne devez rien.",
      ],
    },
    {
      title: "Les abonnements",
      body: [
        "Un abonnement réserve vos visites au même jour et à la même heure, au rythme de la formule\u00a0: chaque semaine, aux deux semaines ou toutes les quatre semaines. Ces créneaux ne sont proposés à personne d'autre.",
        `Un cycle correspond au nombre de visites de la formule réellement effectuées — quatre, deux ou une. Une visite annulée, de votre côté ou du nôtre, ne compte pas\u00a0: le cycle se prolonge jusqu'à la visite suivante, et une visite de remplacement est ajoutée en fin de série. Un cycle qui n'est pas terminé ${CYCLE_MAX_WEEKS} semaines après sa première visite nous amène à vous appeler pour convenir de la suite.`,
        `Le montant d'un cycle est fixé à la souscription et garanti douze mois, soit ${TERM_SERIES} séries de ${SERIES_CYCLES} cycles. Il se règle à la première visite du cycle, sur place. Nous vous appelons ${SERIES_NOTICE_DAYS} jours avant la fin d'une série pour confirmer la suivante.`,
        "Les frais de déplacement de votre zone, s'il y en a, s'appliquent à chaque visite selon sa durée, comme pour une séance, et se règlent avec le cycle.{suboffer}",
      ],
    },
    {
      title: "La collecte et livraison",
      body: [
        "Nous ramassons vos vêtements à l'adresse et dans la plage horaire choisies, nous les repassons, avec nettoyage si vous le demandez, puis nous vous les rapportons, pliés sur carton ou sur cintre. La date de livraison est annoncée à la réservation.",
        "L'estimation affichée pendant la réservation découle des pièces que vous déclarez. Le montant final est calculé sur les pièces réellement reçues, et se règle à la livraison, par Interac ou en argent comptant.",
      ],
      list: [
        "Nous ne prenons pas les vêtements humides, le cuir, le suède et la fourrure, ni les robes de mariée. Sans l'option nettoyage, nous ne prenons pas les complets, les robes de soirée ni les pièces marquées «\u00a0nettoyage à sec seulement\u00a0», et un vêtement sale est refusé. Une pièce refusée vous est rendue et n'est pas facturée.",
        "Vos vêtements nous sont remis propres et secs, dans un sac fermé, les poches vidées. NIVEX ne répond pas des objets laissés dans les poches.",
        "Avec l'option nettoyage, chaque pièce suit la grille publiée sur la page du nettoyage, prix avant taxes (TPS et TVQ en sus). Nous suivons l'étiquette d'entretien\u00a0; sur une tache ancienne, le résultat peut varier, et nous vous prévenons avant tout traitement spécial.",
        "Les défauts déjà présents (taches, accrocs, boutons manquants) sont notés et photographiés à la collecte. NIVEX n'en est pas responsable.",
        "En cas de perte ou de dommage causé par notre faute, nous vous indemnisons entièrement.",
        "Des vêtements qui ne peuvent pas être livrés 30\u00a0jours après la date prévue sont gardés à vos frais, après un avis.",
        "Abonnement collecte\u00a0: la formule choisie fixe le nombre de pièces et le rythme des passages, le même jour et dans le même créneau chaque semaine (ou toutes les deux semaines). Le premier passage ne fait que ramasser\u00a0; chaque passage suivant rapporte les vêtements de la fois précédente. Un mois compte quatre semaines et se règle à son premier passage, par Interac ou en argent comptant. Un passage annulé ne compte pas, et le mois se prolonge d'autant. Le prix est fixé à la souscription. Pour déplacer ou annuler un passage, ou mettre fin à l'abonnement, écrivez-nous ou appelez-nous au plus tard la veille.",
      ],
    },
    {
      title: "Ce dont nous avons besoin chez vous",
      body: [],
      list: [
        "Votre planche à repasser, environ deux mètres carrés dégagés et une prise électrique libre.",
        "Un accès convenu\u00a0: code d'immeuble, stationnement, ascenseur, et l'animal de la maison signalé d'avance.",
        "Les pièces rassemblées, propres et sèches. À domicile, nous repassons, nous ne lavons pas.",
        "Une personne majeure présente à l'arrivée et au départ de l'artisan.",
      ],
    },
    {
      title: "Les pièces délicates",
      body: [
        "Chaque fibre est identifiée avant traitement, et les étiquettes d'entretien font foi. Soie, dentelle, cachemire et plissés sont travaillés à la vapeur sans contact ou sous pattemouille.",
        "En cas de doute, nous vous consultons avant de toucher la pièce. Nous pouvons refuser d'en traiter une dont l'étiquette interdit le repassage, dont l'état laisse craindre un dommage, ou qui exige un traitement que nous ne pratiquons pas. Ce refus est dit sur place, et cette pièce ne vous est pas facturée.",
      ],
    },
    {
      title: "Si quelque chose est abîmé",
      body: [
        "Nous prenons soin de ce que vous nous confiez, et nous répondons des dommages causés par notre faute. Signalez-nous tout dommage sans tarder — idéalement avant notre départ, au plus tard dans les quarante-huit heures — et conservez la pièce en l'état\u00a0: nous devons pouvoir la voir.",
        "Nous ne pouvons pas répondre d'un défaut préexistant, d'une pièce dont l'étiquette d'entretien manque ou induit en erreur, ni d'un dommage résultant d'un traitement que vous avez demandé malgré notre avis contraire.",
        "Rien dans ces conditions n'écarte les droits que la Loi sur la protection du consommateur vous accorde.",
      ],
    },
    {
      title: "Le site",
      body: [
        "Les textes, les images et le dessin de ce site appartiennent à NIVEX. Les consulter et les partager, volontiers\u202f; les reprendre à votre compte, non.",
        "Nous faisons en sorte que le site reste disponible et exact, sans pouvoir le garantir à chaque instant. Une interruption du site n'annule jamais un rendez-vous déjà confirmé.",
        "Les fausses réservations, l'envoi massif de messages et la collecte automatisée ne sont pas permis.",
      ],
    },
    {
      title: "Vos renseignements",
      body: [
        "Ce que nous recueillons, pourquoi, et combien de temps nous le gardons\u00a0: tout est détaillé dans la politique de confidentialité.",
      ],
    },
    {
      title: "Le droit applicable",
      body: [
        "Ces conditions sont régies par les lois du Québec et par les lois du Canada qui s'y appliquent, et les tribunaux du Québec sont compétents.",
        "Avant d'en arriver là, appelez-nous au {phone}. La plupart des différends se règlent en une conversation.",
      ],
    },
    {
      title: "Si ces conditions changent",
      body: [
        "La date inscrite en haut fait foi. Les conditions en vigueur au moment de votre réservation sont celles qui s'appliquent à cette réservation-là.",
      ],
    },
  ],
};

export const fr = {
  code: "fr",
  htmlLang: "fr-CA",
  meta: {
    service: "Repassage à domicile",
    /* Les noms des offres dans les données structurées. Les titres et les
       descriptions des pages vivent dans i18n/seo.ts, hors du dictionnaire. */
    plan: "Abonnement {name}",
    extraHour: "Une heure de plus, décidée sur place",
    ogAlt: "NIVEX — Repassage à domicile de prestige",
  },
  nav: {
    pickup: "Collecte et livraison",
    home: "Accueil",
    story: "L'histoire",
    services: "Prestations",
    how: "Déroulement",
    faq: "Questions",
    pricing: "Tarifs",
    book: "Réserver",
    contact: "Contact",
  },
  brand: {
    name: "NIVEX",
    tagline: "Repassage à domicile de prestige",
    values: "Doux, délicat et élégant",
    phone: PHONE,
    phoneHref: PHONE_HREF,
    email: "contact@nivexrepassage.ca",
    emailHref: "mailto:contact@nivexrepassage.ca",
  },
  hero: {
    /* La collecte et livraison d'abord (6 décembre 2026). {hours}, {days} :
       les délais de l'onglet Collectes. L'ancien héros dort dans
       lib/i18n/retired.ts (`heroHome`). */
    eyebrow: "Repassage · Collecte et livraison · Montréal · Rive-Sud",
    titleTop: "Nous ramassons, nous repassons,",
    titleBottom: "nous vous rapportons.",
    onSite: "Repassage professionnel, pliage sur carton et emballage. Prêts à ranger en {hours}, ou en {days} avec nettoyage.",
    ctaPrimary: "Réserver une collecte",
    ctaSecondary: "Nous repassons aussi chez vous",
    /* Les autres boutons de séance (page de la présentation). */
    ctaSession: "Réserver une séance",
    /* {first} : le prix de la première séance, depuis les réglages. */
    offer: "Votre première séance est à {first}, une seule fois, sur votre première réservation.",
    scroll: "Faites défiler",
  },
  /* La vidéo de présentation : sa section de l'accueil, sa page et le lien du
     héros. La transcription vit hors du dictionnaire (lib/i18n/video.ts). */
  video: {
    eyebrow: "En vidéo",
    title: "Une minute pour faire connaissance.",
    lede: "Styve, fondateur de NIVEX, présente le service.",
    /* {min} : la durée de la vidéo, à la minute (lib/video.ts). */
    heroLink: "Voir la présentation ({min})",
    transcriptToggle: "Lire la transcription",
    transcriptTitle: "Transcription",
    /* Rien en français : la transcription est celle de la bande son. */
    transcriptNote: "",
    label: "Présentation de NIVEX en vidéo, par Styve, son fondateur",
    fallback: "Votre navigateur ne lit pas cette vidéo.",
    download: "Télécharger la vidéo",
    pageName: "La présentation en vidéo",
  },
  /* Le ruban défile sans fin : un bouton doit pouvoir l'arrêter. */
  marqueeControl: { pause: "Arrêter le défilement", play: "Reprendre le défilement" },
  story: {
    eyebrow: "L'histoire",
    title: "Le blanc, comme au premier jour.",
    /* La version courte, seule à l'accueil depuis le 23 octobre 2026. */
    body:
      "Autrefois, on repassait le dimanche soir. Ce geste n'a pas disparu parce qu'il était inutile\u00a0: c'est le temps qui manque. NIVEX, du latin pour «\u00a0neige\u00a0», le ramène chez vous, avec six ans de métier dans le nettoyage à sec. Nous venons avec la presse, la vapeur et les cintres, nous repassons sur place\u00a0: à domicile, vos vêtements ne quittent pas votre maison.",
    signature: "Styve",
    signatureRole: "Artisan du repassage, fondateur de NIVEX",
    /* Les guillemets font partie de la citation : chaque langue a les siens. */
    quote:
      "«\u00a0Le luxe, ce n'est pas d'avoir beaucoup de vêtements. C'est que chacun soit prêt à être porté.\u00a0»",
  },
  services: {
    eyebrow: "Les prestations",
    title: "Chaque tissu a sa température.",
    /* Les deux façons de nous confier vos vêtements, la collecte d'abord
       (6 décembre 2026), puis les cinq cartes du soin. */
    offers: {
      pickup: {
        name: "Collecte et livraison",
        body: "Nous ramassons vos vêtements, les repassons, les plions sur carton et vous les rapportons, prêts à ranger.",
        cta: "Découvrir la collecte",
      },
      home: {
        name: "Repassage à domicile",
        body: "Nous repassons chez vous, avec notre matériel professionnel. À domicile, vos vêtements ne quittent pas votre maison.",
        cta: "Réserver une séance",
      },
    },
    /* Cinq cartes, une phrase chacune. Elles disent le soin, pas une
       prestation du moteur : aucune ne dépend de Réglages. */
    items: [
      { icon: "shirt", name: "Chemises", body: "Col, poignets et plastron nets, rendues sur cintre." },
      { icon: "suit", name: "Complets et vestons", body: "Plis marqués, épaules et revers intacts." },
      { icon: "dress", name: "Robes et pièces délicates", body: "La bonne température pour la soie, le lin et la laine." },
      { icon: "badge", name: "Uniformes scolaires et de travail", body: "Prêts pour toute la semaine." },
      { icon: "linen", name: "Draps et linge de maison", body: "Parures, housses, nappes et serviettes de table." },
    ],
    /* {zone} : les régions qui ont au moins un secteur actif, dans l'ordre
       de la maison — la Rive-Sud, puis Montréal. */
    regions: { south: "Rive-Sud", montreal: "Montréal" },
  },
  how: {
    eyebrow: "Le déroulement",
    title: "Trois étapes, rien de plus.",
    steps: [
      {
        n: "1",
        title: "Planifiez",
        body: "Choisissez votre créneau en ligne. La confirmation part aussitôt par courriel, et le rendez-vous s'inscrit dans l'agenda de votre artisan.",
      },
      {
        n: "2",
        title: "Préparez",
        body: "Avant l'arrivée, rassemblez les pièces à traiter. Un panier, un lit, un dossier de chaise\u00a0: tout convient. Nous nous occupons du reste.",
      },
      {
        n: "3",
        title: "Rencontrez",
        body: "Votre artisan arrive à l'heure convenue. Vous récupérez une garde-robe prête à porter, sur cintres.",
      },
    ],
  },
  pricing: {
    eyebrow: "Tarification",
    title: "Cinq abonnements, un tarif garanti douze mois.",
    /* Sous chaque carte : {detail}, la formule en une ligne, et {n}, son
       volume par cycle, tiré de `capacityPieces`. */
    planLine: "{detail}, jusqu'à {n} pièces",
    perCycle: "/ cycle",
    insteadOf: "au lieu de",
    subscribe: "S'abonner",
    /* {min} et {price} : la séance d'essai, depuis les réglages. */
    trial: "Pour essayer une fois\u00a0: la séance de {min}, {price}.",
    /* La même, tant que la première séance a son prix ({first}). */
    trialFirst: "Pour essayer une fois\u00a0: la séance de {min}, {first} la première fois, puis {price}.",
    seeAll: "Voir les prix à la pièce",
    /* {first} et {price} : la première séance et le prix plein, depuis les réglages. */
    firstFree: "Première séance à {first}",
    firstFreeConditions:
      `Sur toute première réservation d'une séance de ${FIRST_FREE_MIN} ou plus, au lieu de {price}. Une seule utilisation par client. Non applicable aux abonnements ni aux pièces à l'unité.`,
  },
  /* La capacité d'une séance, le seul chiffre de quantité du site. {n}, {a},
     {b} : des pièces, tirées de `capacityPieces` ; {da}, {db} : des durées.
     Ce que contient une séance (l'installation et le rangement, le temps de
     repassage) ne se dit plus depuis le 25 novembre 2026, à la demande de
     l'artisan : sa phrase dort dans `lib/i18n/retired.ts`. */
  capacity: {
    upTo: "Jusqu'à {n} pièces",
    perCycle: "Jusqu'à {n} pièces par cycle",
    caveat: "Le nombre de pièces varie selon la taille, le type et la matière des vêtements.",
    sentence: "Jusqu'à {a} pièces en {da}, et jusqu'à {b} en {db}, selon la taille, le type et la matière des vêtements.",
  },
  testimonials: {
    eyebrow: "Ce qu'on en dit",
    title: "Des penderies transformées.",
  },
  faq: {
    eyebrow: "Questions",
    title: "Ce qu'on nous demande.",
    /* Sept questions, deux ou trois phrases chacune. {capacity} : la phrase
       de `capacity`, remplie depuis la durée minimale réglée ; {zone} : les
       secteurs actifs. Les données structurées reprennent ces réponses. */
    items: [
      {
        q: "Est-ce que vous ramassez les vêtements\u202f?",
        a: "Oui, avec la collecte et livraison\u00a0: nous ramassons vos vêtements, les repassons et vous les rapportons. Vous préférez qu'ils restent chez vous\u202f? Nous repassons aussi à domicile, avec notre matériel professionnel.",
      },
      {
        q: "Faut-il fournir la planche et le fer\u202f?",
        a: "La planche, oui\u00a0; le reste, non. Votre artisan arrive avec le matériel professionnel\u00a0: générateur de vapeur, fer, pattemouilles, cintres. Prévoyez votre planche à repasser, une prise électrique et environ deux mètres carrés.",
      },
      {
        q: "Combien de vêtements repassez-vous en une séance\u202f?",
        a: "{capacity}",
      },
      {
        q: "Dois-je être présent pendant la séance\u202f?",
        a: "Idéalement pour l'accueil et le départ. Entre les deux, vous vaquez à vos occupations. Certains clients partent travailler après nous avoir ouvert\u00a0: il suffit d'en convenir d'avance.",
      },
      {
        /* La liste de quartiers (lib/areas.ts), en une phrase ({areas}), et
           l'invitation \u00e0 \u00e9crire ({missing}). Depuis le 13 novembre 2026, \u00e0 la
           place de \u00ab Quelles zones desservez-vous ? \u00bb (i18n/retired.ts). */
        q: "Venez-vous dans mon quartier\u202f?",
        a: "{everywhere} Les frais de déplacement dépendent de la zone\u00a0: la page Tarifs les donne, et votre code postal vous dit tout de suite dans quelle zone vous êtes.",
      },
      {
        q: "Comment se fait le paiement\u202f?",
        a: "Sur place, à la fin de la séance\u00a0: comptant, virement Interac ou carte. Aucun prépaiement n'est demandé en ligne. Un abonnement se règle à la première visite de chaque cycle.",
      },
      {
        q: "Puis-je annuler ou déplacer mon rendez-vous\u202f?",
        a: `Oui. Une séance s'annule en ligne jusqu'à ${CANCEL_WINDOW_HOURS} heures avant, depuis le lien de votre courriel de confirmation\u00a0; pour la déplacer, appelez-nous au ${PHONE} dans le même délai. Une visite d'abonné s'annule ou se déplace en ligne jusqu'à 23 h 59 la veille.`,
      },
    ],
  },
  cta: {
    /* {first} : le prix de la première séance. */
    title: "Votre première séance à {first}.",
    /* Le même bandeau, quand l'artisan ne propose pas l'offre. */
    titlePlain: "Réservez votre séance.",
    body: "Choisissez un créneau. La confirmation part par courriel, avec l'invitation pour votre agenda.",
    button: "Réserver maintenant",
    or: "ou appelez le",
  },
  /* La phrase de la zone desservie, remplie depuis les secteurs actifs. */
  zoneText: {
    served: "Secteurs desservis\u00a0: {list}.",
    montreal: "À Montréal\u00a0: {list}.",
    /* Tant qu'aucun quartier de l'île ne paie de déplacement
       (`montrealTravelFree`) : /llms.txt. */
    montrealFree: "Aucuns frais de déplacement à Montréal.",
    none: "La réservation en ligne est fermée pour tous les secteurs en ce moment. Appelez-nous.",
    /* Depuis le 30 décembre 2026 : une zone C reçoit tout code canadien
       valide (`canadaZone`), et la zone desservie s'annonce en régions
       entières, partout où elle se nomme (`servedText`). */
    everywhere: "Partout à Montréal et sur la Rive-Sud. Plus loin, réservez en ligne et nous vous appelons.",
    /* Zone C : avant de confirmer, puis dans le courriel et le texto. */
    callFirst: CALL_FIRST.fr as string,
  },
  /* La section « Secteurs desservis » de l'accueil. Depuis le 30 décembre
     2026, elle annonce les régions entières (`zoneText.everywhere`) ; la
     liste des quartiers de l'artisan et ses textes dorment dans retired.ts. */
  areas: {
    eyebrow: "Nous venons chez vous",
    title: "Secteurs desservis",
    /* Le lien de la section de l'accueil vers les frais de chaque zone. */
    fees: "Les frais de déplacement de chaque zone",
  },
  /* La page Montréal. Les montants, la durée minimale et les délais y sont
     remplis depuis les réglages, comme sur la page Tarifs. */
  montreal: {
    eyebrow: "Montréal",
    title: "Repassage à domicile à Montréal",
    lede:
      "NIVEX repasse vos vêtements et votre literie sur place, chez vous, à Montréal. À domicile, vos vêtements ne quittent pas votre maison.",
    areasTitle: "Quartiers desservis",
    /* Depuis le 30 décembre 2026, toute l'île est desservie : les quartiers
       nommés, et le reste de l'île dans sa zone. */
    areasLede: "Nous venons partout sur l'île de Montréal, avec notre matériel. Voici les quartiers que nous nommons\u00a0; les frais de chaque zone suivent plus bas. Entrez votre code postal pour connaître les vôtres.",
    /* La même, quand aucun quartier de l'île ne paie de déplacement. */
    areasLedeFree: "L'artisan se déplace dans ces quartiers avec son matériel. Entrez votre code postal pour vérifier votre adresse.",
    /* Bien en vue en haut de la page, tant qu'aucun quartier de l'île ne paie
       de déplacement (`montrealTravelFree`). */
    free: "Aucuns frais de déplacement à Montréal",
    freeDetail: "Quelle que soit la durée de la séance, abonnements compris.",
    none: `Aucun quartier de Montréal n'est ouvert à la réservation en ligne pour le moment. Appelez-nous au ${PHONE}.`,
    conditionsTitle: "Conditions à Montréal",
    conditionsLede: "Les mêmes que sur la page {link}, tirées des mêmes réglages.",
    rate: "Tarif",
    rateValue: "{rate} de l'heure, soit {entry} pour une séance de {min}.",
    minimum: "Durée minimale",
    minimumValue: "Une séance dure au moins {min}.",
    travel: "Frais de déplacement",
    travelNote: "Par visite, en plus du prix de la séance.",
    /* Ajoutée seulement quand l'artisan propose l'offre. */
    travelNoteOffer: "Le prix de la première séance ne les couvre pas et ne les réduit pas.",
    /* {offer} de la réponse sur les frais, même condition. */
    feesOffer: "Le prix de la première séance ne les couvre jamais.",
    /* La réponse sur les frais ({fees}), quand aucun quartier desservi n'en a. */
    feesFree: "Aucuns frais de déplacement à Montréal, quelle que soit la durée de la séance, abonnements compris.",
    faqTitle: "Questions sur Montréal",
    faq: [
      {
        q: "Dans quel délai puis-je obtenir un rendez-vous\u202f?",
        a: "Les créneaux en ligne s'ouvrent à partir de {lead} à l'avance, et jusqu'à {horizon}. Vous choisissez votre heure dans le formulaire, et la confirmation part aussitôt par courriel.",
      },
      {
        q: "Combien coûtent les frais de déplacement à Montréal\u202f?",
        a: "{fees} Ils s'appliquent à chaque visite et s'ajoutent au prix de la séance.{offer}",
      },
      {
        q: "Que dois-je fournir\u202f?",
        a: "Votre planche à repasser, une prise électrique et environ deux mètres carrés dégagés. Le générateur de vapeur, le fer, les pattemouilles et les cintres arrivent avec l'artisan. Précisez dans la réservation l'accès à l'immeuble et le stationnement.",
      },
    ],
    link: "Repassage à domicile à Montréal\u00a0: quartiers desservis et conditions",
    cta: "Réserver une séance",
  },
  zoneCheck: {
    label: "Votre code postal",
    placeholder: "J4K 1A1",
    check: "Vérifier",
    checking: "Vérification…",
    served: "Votre adresse est desservie.",
    servedWithFee: "Desservie, avec des frais de déplacement de {fee} par visite ({long} pour une séance de {hours} ou plus).",
    servedWithFlatFee: "Desservie, avec des frais de déplacement de {fee} par visite.",
    /* Zone C, après le montant : `zoneText.callFirst`. Une adresse refusée
       n'arrive que si la grille n'a plus de zone pour tout le Canada. */
    unknown: "Cette adresse ne peut pas être réservée en ligne pour l'instant. Appelez-nous au {phone}.",
    /* Six caractères tapés, mais pas un code postal canadien. */
    invalid: "Ce code postal n'est pas valide. Vérifiez-le, par exemple J4K 1A1.",
    /* Zone C, sous le montant. */
    zone: "{zone}\u00a0: ",
    callFirst: CALL_FIRST.fr as string,
    error: "La vérification n'a pas abouti. Réessayez, ou appelez-nous au",
  },
  booking: {
    title: "Réserver une séance",
    lede: "Quatre étapes, deux minutes. Vous choisissez votre heure, la confirmation part aussitôt.",
    steps: ["Formule", "Adresse", "Créneau", "Confirmation"],
    progress: "Progression",
    step1: {
      title: "Que souhaitez-vous réserver\u202f?",
      hint: "La séance pour essayer une fois, ou un abonnement pour un service régulier.",
      /* {min} : la durée de la séance d'essai, depuis les réglages. */
      session: "La séance de {min}",
      sessionNote: "Pour essayer une fois.",
      /* Un abonnement se poursuit dans son propre tunnel. */
      planNext: "Vous choisirez ensuite le jour et l'heure de votre première visite.",
      planCta: "Continuer vers l'abonnement",
      units: "Pièces à l'unité (optionnel)",
      unitsHint: "Une pièce ajoutée à votre séance, au prix de la grille.",
      unitsShow: "Ajouter des pièces à l'unité",
      unitsHide: "Masquer les pièces à l'unité",
      /* {amount} : le total des pièces à l'unité, en fourchette s'il y a lieu. */
      unitsTotal: "dont pièces à l'unité\u00a0: {amount}",
      qty: "Quantité",
      less: "Diminuer la quantité",
      more: "Augmenter la quantité",
      estimate: "Estimation",
      duration: "Durée",
      price: "Montant estimé",
      hours: "h",
      minutes: "min",
      firstFreeApplied: "Prix de la première séance appliqué",
      /* Le navigateur ne sait pas si le client a déjà réservé : seul le
         serveur le lit. Le montant offert reste donc une éventualité. */
      firstFreeIfFirst: "Première réservation\u00a0: {amount}, prix de la première séance",
      notes: "Précisions (optionnel)",
      notesPlaceholder: "Pièces fragiles, accès à l'immeuble, animal à la maison, stationnement…",
    },
    step2: {
      title: "Où vous rejoignons-nous\u202f?",
      name: "Nom complet",
      email: "Courriel",
      phone: "Téléphone",
      address: "Adresse",
      addressPlaceholder: "123 rue Principale, app. 4",
      city: "Ville",
      postal: "Code postal",
      postalPlaceholder: "J4K 1A1",
      /* Seulement si la grille n'a plus de zone pour tout le Canada. */
      unknown: "Cette adresse ne peut pas être réservée en ligne pour l'instant. Appelez-nous\u00a0:",
      checking: "Vérification de la zone…",
      travelFree: "Votre adresse est desservie, déplacement compris.",
      inZone: "Parfait, vous êtes dans la zone desservie.",
      travelFee: "Frais de déplacement",
      travelNote: "Ces frais s'ajoutent au prix de la séance.",
      travelNoteOffer: "Le prix de la première séance ne les couvre pas et ne les réduit pas.",
      heardFrom: "Comment avez-vous connu NIVEX\u202f? (facultatif)",
      heardFromEmpty: "Je préfère ne pas le dire",
      heardFromOptions: {
        "porte-a-porte": "Une visite à ma porte ou une carte de NIVEX",
        "recommandation": "La recommandation d'un proche",
        "facebook": "Facebook",
        "instagram": "Instagram",
        "linkedin": "LinkedIn",
        "google": "Une recherche Google",
        "assistant-ia": "Un assistant IA (ChatGPT ou autre)",
        "autre": "Autre",
      },
      referredBy: "Qui vous a recommandé\u202f? (facultatif)",
      partnerCode: "Code partenaire (facultatif)",
      partnerCodeUnknown: "Ce code n'est pas reconnu.",
      partnerCodeOk: "Code reconnu.",
      /* La planche à repasser (14 novembre 2026), mots de l'artisan. Une
         réponse obligatoire ; « Non » et « Je ne suis pas sûr » laissent
         réserver, et l'artisan appelle avant la séance. */
      board: {
        question: "Avez-vous une planche à repasser en bon état\u202f?",
        help: "Nous apportons le fer professionnel et tout le matériel. Vous fournissez seulement une planche stable, avec sa housse.",
        options: { yes: "Oui", no: "Non", unsure: "Je ne suis pas sûr" },
        contact: "Merci de nous l'indiquer. Notre équipe vous contactera avant votre séance pour trouver une solution.",
        required: "Choisissez une réponse.",
        summary: "Planche à repasser",
      },
    },
    step3: {
      title: "Quand vous conviendrait-il\u202f?",
      hint: "Seules les heures libres sont proposées\u202f; un jour grisé est complet ou fermé.",
      loading: "Lecture de l'horaire…",
      noneInRange: "Aucune heure libre sur ces deux semaines. Essayez d'autres dates, ou appelez-nous\u00a0:",
      horizon: "La réservation en ligne porte sur les {n} prochains jours. Pour une date plus lointaine, appelez-nous\u00a0:",
      prevDays: "Quinzaine précédente",
      nextDays: "Quinzaine suivante",
      morning: "Matin",
      afternoon: "Après-midi",
      evening: "Soirée",
      timezone: "Fuseau\u00a0: heure de l'Est (Montréal).",
      durationLine: "Durée de la séance\u00a0: {duration}",
      /* Sous les créneaux, dans les deux tunnels. Ce que contient la séance
         (installation, rangement, temps de repassage) ne s'y dit plus depuis
         le 25 novembre 2026. */
      arrival: "Votre artisan arrive à l'heure du début.",
      comment: "Commentaire libre (facultatif)",
      commentPlaceholder: "Une contrainte d'horaire, une heure à éviter, un accès particulier…",
    },
    step4: {
      title: "Tout est exact\u202f?",
      when: "Rendez-vous",
      where: "Adresse",
      what: "Prestations",
      who: "Coordonnées",
      total: "Estimation",
      travelFee: "Frais de déplacement",
      travelHint: "Non couverts par le prix de la première séance",
      grandTotal: "Total estimé",
      consent:
        "Je comprends que l'estimation est indicative et que le montant final sera confirmé sur place avant le début de la séance.",
      submit: "Confirmer la réservation",
      submitting: "Confirmation en cours…",
    },
    /* Ce que la politique de confidentialité et les conditions annoncent
       « en réservant » : dit ici, au moment où les coordonnées sont données,
       avec la date de leur dernière révision. Commun aux deux tunnels. */
    legal: {
      data: "Vos coordonnées servent à vos rendez-vous\u00a0: la confirmation et tout changement vous parviennent par courriel ou par texto. Elles sont conservées hors du Québec, chez les fournisseurs nommés dans la politique de confidentialité.",
      accept: "J'accepte les {terms} et la {privacy}, révisées le {date}.",
      terms: "conditions d'utilisation",
      privacy: "politique de confidentialité",
      newTab: "nouvel onglet",
    },
    back: "Retour",
    next: "Continuer",
    success: {
      title: "C'est confirmé.",
      /* Zone C : la demande est reçue, la séance n'est pas encore confirmée. */
      titleCall: "Demande reçue.",
      bodyCall: "Votre créneau vous est réservé. Le courriel qui vient de partir reprend votre demande.",
      bodyCallNoEmail: "Votre créneau vous est réservé. Le courriel n'a pas pu partir\u00a0: notez votre référence, elle suffit.",
      body: "Votre rendez-vous est pris. Un courriel de confirmation vient de partir, avec l'invitation pour votre agenda\u202f; votre artisan a été prévenu.",
      bodyNoEmail: "Votre rendez-vous est pris et votre artisan a été prévenu. Le courriel de confirmation n'a pas pu partir — notez votre référence, elle suffit.",
      /* La seule phrase sur les rappels, depuis le retrait du texto de deux
         heures avant (14 novembre 2026). */
      reminder: "Vous recevrez un rappel la veille de votre séance.",
      wanted: "Rendez-vous",
      ref: "Référence",
      manage: "Gérer ma réservation",
      home: "Retour à l'accueil",
    },
    errors: {
      taken: "Ce créneau vient d'être pris. Choisissez-en un autre.",
      stale: "Cette heure n'est plus disponible. Choisissez-en une autre.",
      paused: `La prise de rendez-vous est momentanément suspendue. Appelez-nous au ${PHONE}, nous vous trouvons une place.`,
      tooMany: `Cette réservation ne peut pas être prise en ligne pour l'instant. Appelez-nous au ${PHONE}\u00a0: nous la poserons avec vous.`,
      generic: "Une erreur est survenue. Réessayez, ou appelez-nous directement.",
      required: "Ce champ est requis",
      email: "Courriel invalide",
      phone: "Numéro invalide",
      postal: "Code postal invalide (ex. J4K 1A1)",
      unknownArea: `Cette adresse ne peut pas être réservée en ligne pour l'instant. Appelez-nous au ${PHONE}.`,
      fields: "Vérifiez ces renseignements\u00a0: {fields}.",
    },
  },
  manage: {
    title: "Votre réservation",
    status: {
      confirmed: "Confirmée",
      cancelled: "Annulée",
      completed: "Terminée",
      pending: "En attente",
    },
    cancel: "Annuler la réservation",
    cancelConfirm: "Annuler définitivement ce rendez-vous\u202f?",
    cancelled: "Votre réservation a été annulée. Votre artisan en a été informé.",
    tooLate: `Ce rendez-vous a lieu dans moins de ${CANCEL_WINDOW_HOURS} h. Appelez-nous au ${PHONE}.`,
    notFound: "Réservation introuvable. Vérifiez le lien reçu par courriel.",
    rebook: "Prendre un nouveau rendez-vous",
  },
  optOut: {
    title: "Ne pas compter ce navigateur",
    done: "Ce navigateur n'est plus compté.",
    body: "Vos passages sur le site depuis ce navigateur ne sont plus envoyés, ni au journal des visites, ni à la mesure de fréquentation de l'hébergeur. Ouvrez ce même lien une fois dans chaque autre navigateur que vous utilisez\u00a0: Safari, Chrome, le navigateur intégré de Facebook ou d'Instagram, l'ordinateur.",
    refused: "Ce navigateur refuse de garder le marqueur, sans doute parce qu'il est en navigation privée. Ouvrez le lien dans une fenêtre ordinaire.",
    back: "Retour à l'accueil",
  },
  /* La page d'une adresse qui ne mène nulle part : faute de frappe, vieux
     lien partagé, code QR mal recopié. */
  notFound: {
    title: "Cette page a pris le pli.",
    body: "Elle n'existe pas, ou plus. Revenons à quelque chose de bien repassé.",
    home: "Retour à l'accueil",
  },
  subscribe: {
    title: "S'abonner",
    lede: "Vous choisissez une seule fois votre formule, votre jour et votre heure. Les visites se suivent ensuite au rythme de la formule, et chaque créneau vous est réservé.",
    steps: ["Formule", "Adresse", "Créneau", "Confirmation"],
    plan: {
      title: "Quelle formule\u202f?",
      hint: "Un cycle correspond aux visites de la formule réellement effectuées. Il se règle à sa première visite, sur place.",
      perCycle: "/ cycle",
      /* Lu seulement par les lecteurs d'écran, devant le prix barré. */
      insteadOf: "au lieu de",
      visits: "{n} × {duration}",
      noFirstHour: "Le prix de la première séance ne s'applique pas aux abonnements.",
    },
    address: {
      title: "Où vous rejoignons-nous\u202f?",
      travelFee: "Frais de déplacement\u00a0: {fee} par visite.",
      cycleTotal: "Total d'un cycle, frais compris\u00a0: {total}.",
    },
    slot: {
      title: "Votre première visite",
      hint: "Choisissez la date et l'heure de la première visite. Les suivantes tomberont le même jour, à la même heure, {rhythm}.",
      checking: "Vérification des {n} dates de la série…",
      free: "Les {n} dates de la série sont libres.",
      showDates: "Voir les dates",
      hideDates: "Masquer les dates",
      conflicts: "Ce créneau ne tient pas sur toute la série. Ces dates posent problème\u00a0:",
      reasons: { busy: "déjà réservée", closed: "hors de notre horaire", lead: "trop proche", invalid: "date invalide" },
      alternatives: "Ces créneaux sont libres sur toute la série\u00a0:",
      noAlternative: `Aucun autre créneau des deux semaines suivantes ne tient sur toute la série. Choisissez une autre heure, ou appelez-nous au ${PHONE}.`,
      failed: "La vérification n'a pas abouti. Réessayez dans un instant.",
    },
    confirm: {
      title: "Tout est exact\u202f?",
      plan: "Formule",
      rhythm: "Rythme",
      first: "Première visite",
      series: "Visites réservées",
      seriesValue: "{n} visites, jusqu'au {last}",
      cycle: "Formule, par cycle",
      travel: "Frais de déplacement du cycle",
      total: "Total d'un cycle",
      payment: "Le cycle se règle à sa première visite, sur place\u00a0: comptant, virement Interac ou carte. Rien n'est payé en ligne.",
      rule: "Chaque visite s'annule ou se déplace sans frais jusqu'à 23 h 59 la veille, depuis le lien reçu par courriel. Une visite annulée ne compte pas\u00a0: elle est ajoutée en fin de série.",
      consent: "J'ai lu ces modalités. Je comprends qu'un cycle correspond aux visites effectuées, et qu'il se règle à sa première visite.",
      submit: "Confirmer l'abonnement",
      submitting: "Confirmation en cours…",
    },
    success: {
      title: "Votre abonnement est en place.",
      /* Zone C : la demande est reçue, rien n'est encore confirmé. */
      titleCall: "Votre demande d'abonnement est reçue.",
      bodyCall: "Vos créneaux vous sont réservés. Le courriel qui vient de partir reprend votre demande, avec le lien pour la gérer.",
      bodyCallNoEmail: "Vos créneaux vous sont réservés. Le courriel n'a pas pu partir\u00a0: notez votre référence et gardez le lien ci-dessous.",
      body: "Vos visites sont réservées. La confirmation vient de partir par courriel, avec le lien pour gérer chaque visite.",
      bodyNoEmail: "Vos visites sont réservées. Le courriel de confirmation n'a pas pu partir\u00a0: notez votre référence et gardez le lien ci-dessous.",
      first: "Première visite",
      ref: "Référence",
      manage: "Gérer mes visites",
    },
    errors: {
      conflicts: "Une date de la série vient d'être prise. Choisissez un autre créneau.",
      tooMany: `Cet abonnement ne peut pas être pris en ligne. Appelez-nous au ${PHONE}\u00a0: nous le poserons avec vous.`,
    },
  },
  subManage: {
    title: "Votre abonnement",
    status: { active: "En cours", ended: "Terminé" },
    cycleLabel: "Cycle en cours",
    cycleNow: "Cycle {c} — {d}/{n} visites faites",
    amount: "Montant d'un cycle",
    payment: "Le cycle se règle à sa première visite, sur place.",
    rhythm: "Rythme",
    upcoming: "Vos prochaines visites",
    rank: "Visite {i}/{n} · cycle {c}",
    makeup: "Remplacement",
    cancelledTag: "Annulée",
    move: "Déplacer",
    cancel: "Annuler",
    cancelConfirm: "Annuler cette visite\u202f? Elle ne comptera pas dans votre cycle, et une visite sera ajoutée en fin de série.",
    moveTitle: "Choisissez la nouvelle heure",
    moveConfirm: "Déplacer cette visite au {when}\u202f?",
    keep: "Garder",
    confirmMove: "Déplacer",
    tooLate: "Le délai en ligne est passé (23 h 59 la veille). Pour cette visite, appelez-nous\u00a0:",
    rule: "Chaque visite s'annule ou se déplace sans frais jusqu'à 23 h 59 la veille.",
    ended: "Cet abonnement a pris fin.",
    notFound: "Abonnement introuvable. Vérifiez le lien reçu par courriel.",
    replaced: "Visite annulée. Elle est remplacée le {when}.",
    replacedNone: "Visite annulée. Nous vous appellerons pour la replacer en fin de série.",
    moved: "Visite déplacée.",
    done: "{n} visites déjà effectuées.",
    doneOne: "Une visite déjà effectuée.",
    errors: {
      tooLate: "Le délai est passé. Appelez-nous pour toute modification.",
      taken: "Ce créneau vient d'être pris. Choisissez-en un autre.",
      tooMany: `Plusieurs changements ont déjà été faits aujourd'hui. Pour un autre, appelez-nous au ${PHONE}.`,
    },
  },
  footer: {
    tagline: "Repassage à domicile de prestige",
    rights: "Tous droits réservés",
    zone: "Zone desservie",
    hours: "Horaire",
    /* Sous les heures d'un jour qui changent à une date encore à venir
       (lib/hours.ts) : {date}, « 5 décembre ». */
    changeFrom: "à partir du {date}",
    legal: "Confidentialité",
    terms: "Conditions d'utilisation",
    admin: "Espace artisan",
    craft: "Fait avec soin sur la Rive-Sud",
    /* NIVEX Pro, le pressage en atelier : au pied de page seulement, jamais
       au menu (30 novembre 2026). */
    /* Le nettoyage, service secondaire (29 décembre 2026) : au pied de page, jamais au menu. */
    cleaning: "Nettoyage",
    pro: "Pour les nettoyeurs",
    /* Rouvre la bannière des témoins publicitaires (10 décembre 2026). */
    cookies: "Témoins",
  },
  /* La bannière des témoins publicitaires de Google (Loi 25, 10 décembre
     2026) : refusés tant que le visiteur n'a pas accepté. */
  consent: {
    label: "Témoins publicitaires",
    text: "Avec votre accord, Google dépose des témoins qui nous aident à mesurer l'efficacité de nos annonces. Sans votre accord, aucun témoin publicitaire n'est déposé.",
    accept: "Accepter",
    refuse: "Refuser",
    policy: "Politique de confidentialité",
  },
  contact: {
    eyebrow: "Nous écrire",
    title: "Une question avant de réserver\u202f?",
    lede:
      "Une pièce dont vous n'êtes pas sûr, un horaire particulier, un devis pour un lot important\u00a0: écrivez-nous. Vous recevez une réponse le jour même.",
    name: "Votre nom",
    email: "Votre courriel",
    phone: "Téléphone (optionnel)",
    subject: "Objet (optionnel)",
    subjectPlaceholder: "Devis pour un lot de chemises",
    message: "Votre message",
    messagePlaceholder: "Dites-nous ce dont vous avez besoin…",
    submit: "Envoyer le message",
    submitting: "Envoi en cours…",
    /* Ce que la politique annonce « en nous écrivant par le site » : dit au moment d'écrire. */
    privacyNote: "Votre message et vos coordonnées servent seulement à vous répondre, comme le décrit notre {privacy}.",
    privacyLink: "politique de confidentialité",
    successTitle: "Message envoyé.",
    successBody:
      "Un accusé de réception vient de partir vers votre boîte. Nous vous répondons en général dans la journée.",
    /* Quand l'accusé n'a pas pu partir : le message est là, rien d'autre à attendre. */
    successBodyNoEmail:
      "Votre message est bien enregistré. Nous vous répondons en général dans la journée.",
    another: "Écrire un autre message",
    orCall: "Ou parlez-nous directement",
    phoneLabel: "Téléphone",
    emailLabel: "Courriel",
    hoursLabel: "Disponible",
    hoursValue: "{hours}.",
    /* La ligne d'horaire (`openingLine`) : « du lundi au jeudi et le
       samedi ». `onDay` précède un jour seul à côté d'une suite de jours. */
    from: "du",
    to: "au",
    and: "et",
    onDay: "le",
    /* Ce que la ligne ajoute, entre parenthèses, tant qu'un changement
       d'horaire daté n'est pas venu : « le samedi à partir du 5 décembre ». */
    changeFrom: "{days} à partir du {date}",
    errors: {
      required: "Ce champ est requis",
      email: "Courriel invalide",
      short: "Quelques mots de plus, s'il vous plaît",
      rate: "Vous venez de nous écrire. Laissez-nous quelques minutes pour vous répondre.",
      unavailable:
        `L'envoi ne fonctionne pas pour l'instant. Appelez-nous au ${PHONE} — nous décrochons.`,
      generic: "L'envoi a échoué. Réessayez, ou appelez-nous directement.",
    },
  },
  legal: {
    updatedLabel: "Dernière mise à jour",
    summary: "Sommaire",
    readAlso: "À lire aussi",
    /* {suboffer} des conditions : seulement quand l'artisan propose l'offre. */
    subOffer: "Le prix de la première séance ne s'applique pas aux abonnements.",
    privacy,
    terms,
  },
  tarifs: {
    eyebrow: "Tarification",
    title: "Tarifs du repassage à domicile.",
    /* La séance d'essai, en une ligne : {min} et {price} viennent des réglages. */
    trial: "Pour un premier essai\u00a0: la séance de {min}, {price}.",
    /* La même, tant que la première séance a son prix ({first}). */
    trialFirst: "Pour un premier essai\u00a0: la séance de {min}, {first} la première fois ({price} ensuite).",
    trialCta: "Réserver la séance",
    /* Cinq points au plus. Le premier dit le taux horaire ({rate}) ;
       viennent ensuite ceux-ci. La phrase du contenu d'une séance, qui
       suivait le taux, est retirée depuis le 25 novembre 2026. */
    conditions: {
      title: "Conditions",
      extraHour: "Une heure de plus, décidée sur place\u00a0: {rate}.",
      items: [
        "Paiement sur place, à la fin de la séance\u00a0: comptant, virement Interac ou carte. Aucun prépaiement à la réservation.",
        "Vous prévoyez la planche à repasser, une prise électrique et environ deux mètres carrés dégagés\u00a0; l'artisan apporte le reste.",
        `Une séance s'annule sans frais jusqu'à ${CANCEL_WINDOW_HOURS} heures avant\u00a0; une visite d'abonné, jusqu'à 23 h 59 la veille.`,
      ],
    },
    units: {
      title: "Pièces à l'unité",
      lede: "Pour une pièce ajoutée ponctuellement à une séance réservée.",
      linen: "Literie & linge de maison",
      garments: "Vêtements & tenues",
      note: "Ces prix valent pour une pièce isolée, ajoutée à une séance déjà réservée. Au-delà de quelques pièces, une séance revient moins cher.",
    },
    plans: {
      title: "Abonnements",
      lede: "Un service régulier, et un montant qui baisse à mesure que les séances s'ajoutent.",
      perMonth: "/ cycle",
      cycleNote: "Un cycle correspond aux visites de la formule réellement effectuées, soit environ quatre semaines. Il se règle à sa première visite, sur place.",
      cta: "S'abonner",
      /* Devant le prix à la carte, barré. */
      insteadOf: "au lieu de",
      perks: [
        `L'heure à ${HOURLY_DISCOUNT} de moins qu'une séance à la carte, garantie à la souscription.`,
        "Vos créneaux vous sont réservés\u00a0: le même jour, à la même heure, toute l'année.",
        "Une visite s'annule ou se déplace sans frais jusqu'à 23 h 59 la veille. Elle ne compte pas, et s'ajoute en fin de série.",
        "Amidon léger sur cols et poignets, inclus sans supplément.",
        `Tarif garanti douze mois, soit ${TERM_SERIES} séries de ${SERIES_CYCLES} cycles.`,
      ],
    },
    /* Les frais de déplacement par zone. L'ancienne liste « Ce qui vaut pour
       toutes les séances » est dans retired.ts : les conditions la reprennent. */
    terms: {
      travel: "Frais de déplacement",
      travelFree: "Sans frais de déplacement",
      travelFlat: "{fee} par visite",
      travelShort: "{fee} pour une séance de moins de {hours}",
      travelLong: "{fee} pour une séance de {hours} ou plus",
      /* La version courte des zones (30 décembre 2026) : ce qu'une zone de
         repli couvre en plus de ses secteurs, et la liste repliée. */
      fallbackH: "tout autre code postal de l'île de Montréal et de Laval",
      fallbackAll: "tout autre code postal canadien",
      sectorsOf: "Les secteurs de la {zone}",
      cyclesOf: "Le coût d'un cycle d'abonnement en {zone}",
      travelNote: "Les frais dépendent de la zone et de la durée de la séance. Ils s'ajoutent au prix et s'appliquent à chaque visite, abonnés compris\u202f; un abonné les règle avec son cycle.",
      travelNoteOffer: "Le prix de la première séance ne les couvre pas et ne les réduit jamais.",
      /* Le coût d'un cycle d'abonnement dans une zone qui facture le
         déplacement : {zone}, puis une ligne par formule, frais de chaque
         visite selon sa durée. {visits} est `visitOne` ou `visitMany`. */
      cycleTitle: "Abonnements en {zone}, par cycle",
      cycleLine: "{plan}\u00a0: {price} + {travel} de déplacement, soit {visits}\u00a0×\u00a0{fee}",
      cycleLineFree: "{plan}\u00a0: {price}, sans frais de déplacement",
      visitOne: "1\u00a0visite",
      visitMany: "{n}\u00a0visites",
    },
    firstFreeLabel: "Première séance",
    /* Lu seulement par les lecteurs d'écran, devant le prix barré. */
    insteadOf: "au lieu de",
  },
  beforeAfter: {
    eyebrow: "Le résultat",
    title: "Avant, après",
    lede: "Repassé sur place, remis sur cintre de bois.",
    labels: { before: "Avant", after: "Après" },
    banner: "Vos vêtements, prêts à porter.",
    bannerAlt: "Vêtements repassés par NIVEX, suspendus sur des cintres de bois",
    items: [
      { key: "chemise", name: "Chemise blanche",
        altBefore: "Chemise blanche avant repassage",
        altAfter: "Chemise blanche après repassage" },
      { key: "pantalon", name: "Pantalon de complet",
        altBefore: "Pantalon de complet avant repassage",
        altAfter: "Pantalon de complet après repassage" },
    ],
  },
  /* La galerie n'est plus une section de l'accueil depuis le 23 octobre
     2026 : ses photos se montrent sous les prestations, avec leur seul
     texte de remplacement. Ses titres et ses légendes sont dans retired.ts. */
  gallery: {
    photos: {
      gilet: {
        alt: "Gilet de complet en laine à carreaux, suspendu à un cintre de bois",
      },
      veston: {
        alt: "Veston de tailleur noir présenté sur un mannequin",
      },
      chemises: {
        alt: "Deux surchemises de coton beige suspendues côte à côte",
      },
      ceremonie: {
        alt: "Smoking bleu nuit à passepoil satiné, sur cintre",
      },
      uniformes: {
        alt: "Uniformes scolaires bleus suspendus à une tringle",
      },
    },
  },
  photos: {
    portrait: "Styve, fondateur de NIVEX, avec son matériel de repassage professionnel",
    poste:
      "Le poste de travail NIVEX\u00a0: centrale vapeur, fer, jeannette et cintres de bois, installés chez le client",
    travail: "Finition à la vapeur d'une chemise blanche sur cintre de bois",
    portraitAlt: "Styve Ketchandji Ngaleu, fondateur de NIVEX",
  },
  days: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
  daysShort: ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"],
  months: ["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"],
  closed: "Fermé",
};

/** Le dictionnaire français fait foi : la version anglaise doit en épouser la forme. */
export type Dict = typeof fr;
