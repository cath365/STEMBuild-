// Français. Première version du développeur : à relire par un locuteur natif avant une large diffusion.
// Les noms de menus et de boutons restent en anglais : ce sont ceux des tableaux de bord.
import type { Messages } from "../en";

export const guideFr: Pick<Messages, "quickStart" | "contact"> = {
  quickStart: {
    metaTitle: "Guide de démarrage rapide pour les écoles",
    metaDescription: "Mettez STEMBuild en place dans votre école en un après-midi : inscrire l’école, inviter les enseignants, créer les classes, imprimer les cartes de connexion et mener la première leçon.",
    eyebrow: "Guide de démarrage rapide · À imprimer",
    title: "STEMBuild dans votre école, étape par étape",
    lead: "Une partie pour l’administrateur de l’école, une pour les enseignants, et ce qu’il faut dire aux élèves. Chaque étape indique le menu et le bouton à utiliser.",
    print: "Imprimer ce guide",
    link: "Guide de démarrage rapide",
    englishMenus: "Les tableaux de bord sont en anglais : les noms des menus et des boutons sont donnés en anglais, en gras.",
    adminTitle: "Pour l’administrateur de l’école",
    adminLead: "La personne qui inscrit l’école en devient l’administrateur STEMBuild.",
    admin: [
      "Inscrire l’école", "Remplissez le formulaire [Inscrire votre école](/register-school). Nous vérifions chaque demande, en général sous 2 jours ouvrables, et vous contactons au numéro de téléphone indiqué.",
      "Se connecter", "Une fois l’école approuvée, connectez-vous sur la [page de connexion](/login) avec l’e-mail et le mot de passe choisis dans le formulaire.",
      "Inviter vos enseignants", "Ouvrez **Users**, puis **Invite a teacher** → **Create invitation link**. Envoyez à chaque enseignant son propre lien (par WhatsApp, par exemple). Un lien ne sert qu’une fois et expire au bout de 7 jours ; l’enseignant choisit lui-même son mot de passe.",
      "Mots de passe oubliés", "Ouvrez **Users**, choisissez la personne, puis **Create reset link**. Le lien ne sert qu’une fois, pendant 24 heures.",
      "Quand quelqu’un part", "Ouvrez **Users**, choisissez la personne, puis **Disable account** ou supprimez le compte. **Download their data (JSON)** donne à un parent ou tuteur une copie de ce que STEMBuild conserve.",
    ],
    teacherTitle: "Pour les enseignants",
    teacherLead: "Prévoyez environ 30 minutes avant votre première leçon.",
    teacher: [
      "Créer votre compte", "Ouvrez le lien d’invitation envoyé par l’administrateur de l’école et choisissez un mot de passe d’au moins 12 caractères.",
      "Créer une classe", "Ouvrez **Classes** et appuyez sur **Create class**.",
      "Ajouter vos élèves", "Le plus simple pour les jeunes élèves : dans la classe, utilisez **Add pupils without email**. Tapez les noms des élèves, un par ligne, appuyez sur **Add pupils**, puis sur **Print login cards**. Les mots de passe ne s’affichent qu’une fois : imprimez avant de quitter la page. Les élèves plus âgés qui ont un e-mail peuvent plutôt rejoindre la classe avec le code indiqué sous **Let learners join** (**New code** le change).",
      "Donner du travail", "Dans la classe, utilisez **Assign lesson** (et **Assign project** si besoin), avec une date limite si vous le souhaitez. Vérifiez que la leçon correspond à la carte de vos kits.",
      "Avant la leçon", "Faites connecter les élèves sur chaque appareil, ouvrir la leçon donnée et appuyer sur **Download lesson**, pour qu’elle fonctionne sans Internet. Vérifiez les kits : toutes les pièces présentes, batteries chargées.",
      "Après la leçon", "Ouvrez **Reviews** : regardez la photo, le code et les notes de chaque élève, remplissez la grille, et donnez un retour ou demandez une nouvelle version.",
      "Mot de passe d’élève oublié", "Dans la classe, trouvez l’élève sous **Learners** et appuyez sur **New password**, puis **Print card**.",
    ],
    pupilsTitle: "Ce qu’il faut dire aux élèves",
    pupils: [
      "Connecte-toi avec le nom d’utilisateur et le mot de passe de ta carte. Garde ta carte pour toi, comme une clé.",
      "Sur un ordinateur ou un téléphone partagé, appuie toujours sur **Sign out** quand tu as fini.",
      "Les photos et fichiers que tu rends doivent faire 3,5 Mo au maximum.",
      "Un montage qui ne marche pas vaut quand même la peine d’être rendu : dis honnêtement ce que tu as essayé.",
    ],
    safetyTitle: "Règles de sécurité pour les travaux pratiques",
    safety: [
      "Un enseignant vérifie le câblage avant toute mise sous tension.",
      "On ne travaille avec de vraies batteries, des moteurs, le secteur ou des outils que sous la surveillance d’un enseignant.",
      "Une simulation réussie ne prouve pas qu’un vrai câblage est sans danger.",
      "Les outils d’installation électrique et de tableau électrique servent seulement à apprendre, tant qu’un électricien qualifié ne les a pas relus.",
      "Ne tapez ni noms ni informations personnelles dans les assistants IA.",
    ],
    moreTitle: "Pour aller plus loin",
    more: [
      "Le [guide de l’enseignant](/teachers) décrit une séance pratique complète.",
      "[Confidentialité et sécurité](/privacy) explique ce que STEMBuild conserve et comment le télécharger ou le supprimer.",
    ],
    printed: "Imprimé depuis stembuild.vercel.app/quick-start",
  },
  contact: {
    title: "Contacter STEMBuild",
    email: "E-mail",
    whatsapp: "WhatsApp",
  },
};
