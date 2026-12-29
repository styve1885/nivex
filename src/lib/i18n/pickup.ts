/*
 * La collecte et livraison (6 décembre 2026) : les textes de la page
 * `/collecte`, de son formulaire et de ses conditions, dans les deux
 * langues. Hors des dictionnaires : seules ces pages les lisent, et le
 * formulaire ne reçoit que ses propres libellés (`form`).
 *
 * Tout parle au nom de la maison, « nous ». Les délais ({hours}, {days}), les
 * prix et les frais se remplissent depuis les réglages de l'onglet Collectes :
 * aucun chiffre n'est écrit ici.
 */

export type PickupFormText = {
  stepPieces: string; piecesHelp: string;
  stepOptions: string;
  wash: string; washHelp: string; noWash: string;
  /** {link} : le lien vers la grille du nettoyage, `cleaningGrid`. */
  cleaningNote: string; cleaningGrid: string; cleaningLine: string; express: string; gst: string; qst: string; plusTax: string; unmatched: string;
  finish: string; folded: string; hanger: string; hangerHelp: string;
  perfume: string; noPerfume: string; perfumeLabel: string;
  starch: string;
  cleanDry: string;
  estimate: string; estimateEmpty: string; finalNote: string; fee: string; feeFree: string; feeUnknown: string;
  total: string; freeFrom: string;
  stepAddress: string; postal: string; postalHelp: string; outOfZone: string; inZone: string;
  address: string; dropoff: string; dropoffNote: string; dropoffNotePlaceholder: string;
  stepSlot: string; slotHelp: string; slotLoading: string; slotNone: string; slotError: string;
  pickupOn: string; deliveryOn: string; chooseFirst: string; moreDates: string;
  stepContact: string; name: string; phone: string; email: string; partnerCode: string; partnerCodeUnknown: string; partnerCodeOk: string;
  comment: string; commentPlaceholder: string;
  accept: string; terms: string;
  submit: string; submitting: string;
  doneTitle: string; doneBody: string; doneRef: string;
  errors: {
    pieces: string; postal: string; address: string; slot: string; name: string; phone: string; email: string;
    cleanDry: string; accept: string; taken: string; rate: string; paused: string; generic: string;
  };
};

/** Les libellés propres au formulaire d'abonnement collecte ; les autres viennent de `PickupFormText`. */
export type PlanFormText = {
  stepPlan: string;
  pants: string; pantsHelp: string;
  hangerPlanHelp: string;
  stepDay: string; dayHelp: string; nextPassages: string;
  estimate: string; estimateEmpty: string; total: string; payNote: string; firstNote: string;
  accept: string; terms: string;
  submit: string;
  doneTitle: string; doneBody: string;
  errors: { plan: string; slot: string; generic: string };
};

export type PickupText = {
  eyebrow: string;
  title: string;
  /** {hours}, {days} : les délais des réglages. */
  lede: string;
  cta: string;
  home: string;
  steps: { title: string; items: { title: string; body: string }[] };
  prices: {
    title: string; lede: string; piece: string; price: string;
    options: string; hanger: string; perfume: string; starch: string; included: string;
    fees: string; zoneA: string; zoneB: string; freeFrom: string; noTax: string;
  };
  zone: { title: string; served: string; check: string; montreal: string; southShore: string };
  /** La liste vient des produits actifs de l'onglet Collectes. */
  accepted: { title: string };
  refused: { title: string; items: string[] };
  conditions: { title: string; items: string[] };
  closing: { title: string; home: string };
  form: PickupFormText;
  /** Les abonnements collecte (7 décembre 2026). Les chiffres viennent des réglages. */
  plans: {
    eyebrow: string; title: string; lede: string;
    perMonth: string; shirtsMonth: string; sheetsMonth: string; perPassage: string; sheetsPassage: string;
    weekly: string; biweekly: string; choose: string;
    rulesTitle: string;
    /** {feeA}, {feeB} : les frais par passage ; « comprises » quand ils sont nuls. */
    fees: string; feesIncluded: string; feeZone: string;
    first: string;
    /** {pants}, {hanger}. */
    options: string;
    month: string; pay: string;
    /** Sur la page des abonnements à domicile. */
    fromHome: string;
    cta: string;
    form: PlanFormText;
  };
};

const fr: PickupText = {
  eyebrow: "Collecte et livraison · Montréal · Rive-Sud",
  title: "Nous ramassons, nous repassons, nous vous rapportons.",
  lede: "Repassage professionnel, pliage sur carton et emballage. Prêts à ranger en {hours}, ou en {days} avec nettoyage.",
  cta: "Réserver une collecte",
  home: "Vous préférez que nous repassions chez vous\u202f?",
  steps: {
    title: "Trois étapes",
    items: [
      { title: "Nous ramassons", body: "Laissez votre sac à la porte ou chez le concierge." },
      { title: "Nous repassons et plions", body: "Repassage professionnel, pliage sur carton, emballage, parfum au choix\u00a0; nettoyage sur demande." },
      { title: "Nous vous rapportons", body: "Prêts à ranger en {hours}, ou en {days} avec nettoyage." },
    ],
  },
  prices: {
    title: "Les prix",
    lede: "À la pièce, sans taxe. Le montant final est calculé sur les pièces réellement reçues.",
    piece: "Pièce", price: "Prix",
    options: "Options",
    hanger: "Sur cintre, sous housse\u00a0: {price} par pièce, {max} pièces au plus par commande.",
    perfume: "Parfum au choix", starch: "Col légèrement amidonné", included: "compris",
    fees: "Collecte et livraison",
    zoneA: "Zone A\u00a0: {fee}", zoneB: "Zone B\u00a0: {fee}",
    freeFrom: "Gratuites dès {amount} de commande.",
    noTax: "Aucune taxe ne s'ajoute au repassage. Le nettoyage s'affiche avant taxes (TPS et TVQ en sus).",
  },
  zone: {
    title: "Où nous passons",
    served: "Nous ramassons et livrons {areas}.",
    check: "Entrez votre code postal pour connaître votre zone.",
    montreal: "sur l'île de Montréal",
    southShore: "sur la Rive-Sud ({towns})",
  },
  accepted: { title: "Ce que nous prenons" },
  refused: {
    title: "Ce que nous ne prenons pas",
    items: [
      "Les vêtements humides",
      "Le cuir, le suède et la fourrure",
      "Les robes de mariée",
      "Sans l'option nettoyage\u00a0: les complets, les robes de soirée, les pièces marquées «\u00a0nettoyage à sec seulement\u00a0» et les vêtements sales",
    ],
  },
  conditions: {
    title: "Conditions",
    items: [
      "Vos vêtements nous sont remis propres et secs, dans un sac fermé, les poches vidées. Sans l'option nettoyage, un vêtement sale est refusé.",
      "Avec l'option nettoyage, chaque pièce suit la grille du nettoyage, prix avant taxes (TPS et TVQ en sus). Nous suivons l'étiquette d'entretien\u00a0; sur une tache ancienne, le résultat peut varier, et nous vous prévenons avant tout traitement spécial.",
      "Les défauts déjà présents (taches, accrocs, boutons manquants) sont notés et photographiés à la collecte. NIVEX n'en est pas responsable, ni des objets laissés dans les poches.",
      "En cas de perte ou de dommage causé par notre faute, nous vous indemnisons entièrement.",
      "Vos vêtements sont pliés sur carton\u00a0: une petite marque au pli est normale et disparaît une fois la pièce suspendue.",
      "Le montant final est calculé sur les pièces réellement reçues, et se règle à la livraison, par Interac ou en argent comptant.",
      "Des vêtements qui ne peuvent pas être livrés 30\u00a0jours après la date prévue sont gardés à vos frais, après un avis.",
      "Abonnements collecte\u00a0: un mois compte quatre semaines et se règle à son premier passage. Un passage annulé ne compte pas, et le mois se prolonge d'autant. Pour déplacer ou annuler un passage, ou mettre fin à l'abonnement, écrivez-nous ou appelez-nous au plus tard la veille.",
    ],
  },
  closing: {
    title: "Prêts quand vous l'êtes.",
    home: "Vous préférez que nous repassions chez vous\u202f?",
  },
  form: {
    stepPieces: "Vos pièces",
    piecesHelp: "Un nombre approximatif suffit\u00a0: le montant final est calculé sur les pièces réellement reçues.",
    stepOptions: "Vos options",
    wash: "Avec nettoyage", washHelp: "Livrés en {days}.", noWash: "Repassage seulement",
    cleaningNote: "Le nettoyage suit {link}, prix avant taxes (TPS et TVQ en sus).", cleaningGrid: "la grille du nettoyage",
    cleaningLine: "Nettoyage", express: "Express", gst: "TPS (5\u00a0%)", qst: "TVQ (9,975\u00a0%)", plusTax: "+ taxes",
    unmatched: "Repassage seulement",
    finish: "Finition", folded: "Plié sur carton", hanger: "Sur cintre, sous housse", hangerHelp: "{max} pièces au plus par commande, {price} par pièce.",
    perfume: "Avec parfum", noPerfume: "Sans parfum", perfumeLabel: "Parfum",
    starch: "Col légèrement amidonné",
    cleanDry: "Mes vêtements sont propres et secs.",
    estimate: "Estimation", estimateEmpty: "Ajoutez vos pièces pour voir l'estimation.",
    finalNote: "Le montant final est calculé sur les pièces réellement reçues.",
    fee: "Collecte et livraison", feeFree: "offertes", feeUnknown: "selon votre zone",
    total: "Total estimé", freeFrom: "Collecte et livraison offertes dès {amount}.",
    stepAddress: "Votre adresse",
    postal: "Code postal", postalHelp: "Pour vérifier que nous passons chez vous.",
    outOfZone: "Cette adresse est hors de notre zone pour l'instant. Écrivez-nous ou appelez-nous au {phone}.",
    inZone: "Nous passons chez vous\u00a0: zone {zone}.",
    address: "Adresse (numéro, rue, appartement)",
    dropoff: "Où laissez-vous votre sac\u202f?",
    dropoffNote: "Précisez", dropoffNotePlaceholder: "Code d'entrée, nom du concierge, autre endroit…",
    stepSlot: "Le créneau de collecte",
    slotHelp: "La date et le créneau de livraison s'affichent sous chaque collecte.",
    slotLoading: "Recherche des créneaux…", slotNone: "Aucun créneau libre pour l'instant. Écrivez-nous ou appelez-nous.",
    slotError: "Les créneaux n'ont pas pu se charger. Réessayez dans un instant.",
    pickupOn: "Collecte", deliveryOn: "Livraison prévue", chooseFirst: "Choisissez d'abord avec ou sans nettoyage.", moreDates: "Plus de dates",
    stepContact: "Vos coordonnées",
    name: "Nom complet", phone: "Téléphone", email: "Courriel",
    partnerCode: "Code partenaire (facultatif)", partnerCodeUnknown: "Ce code n'est pas reconnu.", partnerCodeOk: "Code reconnu.",
    comment: "Commentaire (facultatif)", commentPlaceholder: "Une pièce délicate, une précision pour la collecte…",
    accept: "J'accepte les {terms}.", terms: "conditions de la collecte",
    submit: "Réserver la collecte", submitting: "Envoi…",
    doneTitle: "C'est confirmé.",
    doneBody: "Merci, nous passerons récupérer vos vêtements le {pickup}. Livraison prévue le {delivery}. Un courriel de confirmation vous attend.",
    doneRef: "Référence",
    errors: {
      pieces: "Ajoutez au moins une pièce.",
      postal: "Entrez un code postal de notre zone.",
      address: "Entrez votre adresse.",
      slot: "Choisissez un créneau de collecte.",
      name: "Entrez votre nom.",
      phone: "Entrez un numéro de téléphone valide.",
      email: "Entrez un courriel valide.",
      cleanDry: "Sans nettoyage, cochez que vos vêtements sont propres et secs.",
      accept: "Acceptez les conditions de la collecte.",
      taken: "Ce créneau vient d'être pris. Choisissez-en un autre.",
      rate: "Trop de demandes en peu de temps. Appelez-nous, s'il vous plaît.",
      paused: "Les réservations en ligne sont en pause. Appelez-nous, s'il vous plaît.",
      generic: "La réservation n'est pas passée. Réessayez, ou appelez-nous.",
    },
  },
  plans: {
    eyebrow: "Abonnements collecte",
    title: "Vos chemises, chaque semaine, sans y penser.",
    lede: "Une formule, un jour, un créneau. Nous passons à la même heure, nous vous rapportons les vêtements de la fois précédente et prenons les nouveaux.",
    perMonth: "par mois",
    shirtsMonth: "{n}\u00a0chemises par mois", sheetsMonth: "et {n}\u00a0parures de draps",
    perPassage: "{n}\u00a0chemises par passage", sheetsPassage: "et {n}\u00a0parure de draps",
    weekly: "Un passage par semaine", biweekly: "Un passage toutes les deux semaines",
    choose: "Choisir cette formule",
    rulesTitle: "Comment ça marche",
    fees: "Collecte et livraison {feeA} en zone\u00a0A\u00a0; {feeB} par passage en zone\u00a0B.",
    feesIncluded: "comprises", feeZone: "{fee} par passage",
    first: "Le premier passage ne fait que ramasser. À chaque passage suivant, nous rapportons les vêtements de la fois précédente et prenons les nouveaux.",
    options: "Options\u00a0: un pantalon au lieu d'une chemise, {pants} de plus\u00a0; sur cintre, sous housse, {hanger} par pièce.",
    month: "Un mois compte quatre semaines. Un passage annulé ne compte pas\u00a0: le mois se prolonge d'autant.",
    pay: "Le mois se règle au premier passage, par Interac ou en argent comptant. Aucune taxe ne s'ajoute.",
    fromHome: "Vous préférez que nous ramassions vos chemises\u202f? Nos abonnements collecte passent chaque semaine, le même jour, à la même heure.",
    cta: "S'abonner à la collecte",
    form: {
      stepPlan: "Votre formule",
      pants: "Pantalons au lieu de chemises, par passage", pantsHelp: "{price} de plus par pantalon.",
      hangerPlanHelp: "{price} par pièce, {max} pièces au plus par passage.",
      stepDay: "Le jour et le créneau de vos passages",
      dayHelp: "Choisissez votre premier passage\u00a0: les suivants tombent le même jour, au même créneau.",
      nextPassages: "Passages suivants",
      estimate: "Chaque mois", estimateEmpty: "Choisissez une formule pour voir le montant.",
      total: "Total du mois", payNote: "Le mois se règle au premier passage, par Interac ou en argent comptant.",
      firstNote: "Le premier passage ne fait que ramasser.",
      accept: "J'accepte les {terms}.", terms: "conditions de la collecte",
      submit: "Confirmer l'abonnement",
      doneTitle: "C'est confirmé.",
      doneBody: "Merci, votre abonnement {plan} est confirmé. Premier passage le {first}, puis {rhythm}. Un courriel de confirmation vous attend.",
      errors: {
        plan: "Choisissez une formule.",
        slot: "Choisissez le jour et le créneau de votre premier passage.",
        generic: "L'abonnement n'est pas passé. Réessayez, ou appelez-nous.",
      },
    },
  },
};

const en: PickupText = {
  eyebrow: "Pickup and delivery · Montreal · South Shore",
  title: "We pick up, we press, we bring it back.",
  lede: "Professional pressing, folded on card and wrapped. Ready to put away in {hours}, or {days} with cleaning.",
  cta: "Book a pickup",
  home: "Would you rather we iron at your home?",
  steps: {
    title: "Three steps",
    items: [
      { title: "We pick up", body: "Leave your bag at the door or with the concierge." },
      { title: "We press and fold", body: "Professional pressing, folded on card, wrapped, fragrance of your choice; cleaning on request." },
      { title: "We bring it back", body: "Ready to put away in {hours}, or {days} with cleaning." },
    ],
  },
  prices: {
    title: "Prices",
    lede: "Per piece, no tax. The final amount is based on the pieces actually received.",
    piece: "Piece", price: "Price",
    options: "Options",
    hanger: "On hanger, under cover: {price} per piece, up to {max} pieces per order.",
    perfume: "Fragrance of your choice", starch: "Light collar starch", included: "included",
    fees: "Pickup and delivery",
    zoneA: "Zone A: {fee}", zoneB: "Zone B: {fee}",
    freeFrom: "Free from {amount} per order.",
    noTax: "No tax is added to pressing. Cleaning is shown before taxes (GST and QST extra).",
  },
  zone: {
    title: "Where we go",
    served: "We pick up and deliver {areas}.",
    check: "Enter your postal code to see your zone.",
    montreal: "on the island of Montreal",
    southShore: "on the South Shore ({towns})",
  },
  accepted: { title: "What we take" },
  refused: {
    title: "What we do not take",
    items: [
      "Damp clothes",
      "Leather, suede and fur",
      "Wedding dresses",
      "Without the cleaning option: suits, evening dresses, pieces marked \"dry clean only\" and dirty clothes",
    ],
  },
  conditions: {
    title: "Terms",
    items: [
      "Your clothes are handed to us clean and dry, in a closed bag, pockets emptied. Without the cleaning option, dirty clothes are refused.",
      "With the cleaning option, each piece follows the cleaning price list, before taxes (GST and QST extra). We follow the care label; on an old stain, results may vary, and we let you know before any special treatment.",
      "Existing defects (stains, snags, missing buttons) are noted and photographed at pickup. NIVEX is not responsible for them, nor for items left in pockets.",
      "In case of loss or damage caused by our fault, we compensate you in full.",
      "Your clothes are folded on card: a light mark at the fold is normal and disappears once the piece is hung.",
      "The final amount is based on the pieces actually received, and is paid on delivery, by Interac or in cash.",
      "Clothes that cannot be delivered 30 days after the planned date are kept at your expense, after notice.",
      "Pickup subscriptions: a month counts four weeks and is paid at its first pickup. A cancelled pickup does not count, and the month is extended accordingly. To move or cancel a pickup, or end the subscription, write to us or call us by the day before at the latest.",
    ],
  },
  closing: {
    title: "Ready when you are.",
    home: "Would you rather we iron at your home?",
  },
  form: {
    stepPieces: "Your pieces",
    piecesHelp: "An approximate count is enough: the final amount is based on the pieces actually received.",
    stepOptions: "Your options",
    wash: "With cleaning", washHelp: "Delivered in {days}.", noWash: "Pressing only",
    cleaningNote: "Cleaning follows {link}, before taxes (GST and QST extra).", cleaningGrid: "the cleaning price list",
    cleaningLine: "Cleaning", express: "Express", gst: "GST (5%)", qst: "QST (9.975%)", plusTax: "+ taxes",
    unmatched: "Pressing only",
    finish: "Finish", folded: "Folded on card", hanger: "On hanger, under cover", hangerHelp: "Up to {max} pieces per order, {price} per piece.",
    perfume: "With fragrance", noPerfume: "No fragrance", perfumeLabel: "Fragrance",
    starch: "Light collar starch",
    cleanDry: "My clothes are clean and dry.",
    estimate: "Estimate", estimateEmpty: "Add your pieces to see the estimate.",
    finalNote: "The final amount is based on the pieces actually received.",
    fee: "Pickup and delivery", feeFree: "free", feeUnknown: "depends on your zone",
    total: "Estimated total", freeFrom: "Pickup and delivery free from {amount}.",
    stepAddress: "Your address",
    postal: "Postal code", postalHelp: "To check that we come to you.",
    outOfZone: "This address is outside our area for now. Write to us or call us at {phone}.",
    inZone: "We come to you: zone {zone}.",
    address: "Address (number, street, apartment)",
    dropoff: "Where will you leave your bag?",
    dropoffNote: "Details", dropoffNotePlaceholder: "Entry code, concierge's name, another place…",
    stepSlot: "Pickup time",
    slotHelp: "The delivery date and time appear under each pickup.",
    slotLoading: "Looking for times…", slotNone: "No time available for now. Write to us or call us.",
    slotError: "The times could not load. Please try again in a moment.",
    pickupOn: "Pickup", deliveryOn: "Planned delivery", chooseFirst: "First choose with or without cleaning.", moreDates: "More dates",
    stepContact: "Your details",
    name: "Full name", phone: "Phone", email: "Email",
    partnerCode: "Partner code (optional)", partnerCodeUnknown: "This code is not recognized.", partnerCodeOk: "Code recognized.",
    comment: "Comment (optional)", commentPlaceholder: "A delicate piece, a detail for the pickup…",
    accept: "I accept the {terms}.", terms: "pickup terms",
    submit: "Book the pickup", submitting: "Sending…",
    doneTitle: "It's confirmed.",
    doneBody: "Thank you. We will pick up your clothes on {pickup}. Planned delivery: {delivery}. A confirmation email is on its way.",
    doneRef: "Reference",
    errors: {
      pieces: "Add at least one piece.",
      postal: "Enter a postal code in our area.",
      address: "Enter your address.",
      slot: "Choose a pickup time.",
      name: "Enter your name.",
      phone: "Enter a valid phone number.",
      email: "Enter a valid email.",
      cleanDry: "Without cleaning, confirm that your clothes are clean and dry.",
      accept: "Accept the pickup terms.",
      taken: "This time was just taken. Please choose another one.",
      rate: "Too many requests in a short time. Please call us.",
      paused: "Online booking is paused. Please call us.",
      generic: "The booking did not go through. Try again, or call us.",
    },
  },
  plans: {
    eyebrow: "Pickup subscriptions",
    title: "Your shirts, every week, without a thought.",
    lede: "One plan, one day, one time. We come by at the same time, bring back last time's clothes and take the new ones.",
    perMonth: "per month",
    shirtsMonth: "{n} shirts per month", sheetsMonth: "and {n} sheet sets",
    perPassage: "{n} shirts per pickup", sheetsPassage: "and {n} sheet set",
    weekly: "One pickup a week", biweekly: "One pickup every two weeks",
    choose: "Choose this plan",
    rulesTitle: "How it works",
    fees: "Pickup and delivery {feeA} in zone A; {feeB} per pickup in zone B.",
    feesIncluded: "included", feeZone: "{fee} per pickup",
    first: "The first pickup only picks up. At each following pickup, we bring back last time's clothes and take the new ones.",
    options: "Options: trousers instead of a shirt, {pants} extra; on hanger, under cover, {hanger} per piece.",
    month: "A month counts four weeks. A cancelled pickup does not count: the month is extended accordingly.",
    pay: "Each month is paid at its first pickup, by Interac or in cash. No tax is added.",
    fromHome: "Would you rather we pick up your shirts? Our pickup subscriptions come by every week, on the same day, at the same time.",
    cta: "Subscribe to pickup",
    form: {
      stepPlan: "Your plan",
      pants: "Trousers instead of shirts, per pickup", pantsHelp: "{price} extra per pair of trousers.",
      hangerPlanHelp: "{price} per piece, up to {max} pieces per pickup.",
      stepDay: "The day and time of your pickups",
      dayHelp: "Choose your first pickup: the following ones fall on the same day, at the same time.",
      nextPassages: "Following pickups",
      estimate: "Each month", estimateEmpty: "Choose a plan to see the amount.",
      total: "Monthly total", payNote: "Each month is paid at its first pickup, by Interac or in cash.",
      firstNote: "The first pickup only picks up.",
      accept: "I accept the {terms}.", terms: "pickup terms",
      submit: "Confirm the subscription",
      doneTitle: "It's confirmed.",
      doneBody: "Thank you, your {plan} subscription is confirmed. First pickup on {first}, then {rhythm}. A confirmation email is on its way.",
      errors: {
        plan: "Choose a plan.",
        slot: "Choose the day and time of your first pickup.",
        generic: "The subscription did not go through. Try again, or call us.",
      },
    },
  },
};

export function getPickupText(locale: string): PickupText {
  return locale === "en" ? en : fr;
}
