// Messages that the public forms (sign in, join a class, register a school) can get back from the server, in French
// and Portuguese, keyed by the English text the server writes. A message not listed here is shown in English.
// First drafts by the developer: to be reviewed by native speakers before wide use.
import type { Locale } from "./locales";

const FR: Record<string, string> = {
  "Invalid email, username or password.": "E-mail, nom d’utilisateur ou mot de passe incorrect.",
  "Sign-in is temporarily locked after repeated attempts. Try again later.": "La connexion est bloquée pour un moment après plusieurs tentatives. Réessayez plus tard.",
  "Too many unsuccessful sign-in attempts from this network. Wait a few minutes and try again.": "Trop de connexions échouées depuis ce réseau. Attendez quelques minutes et réessayez.",
  "Too many incorrect class codes from this network. Wait a few minutes, then check the code with your teacher.": "Trop de codes de classe erronés depuis ce réseau. Attendez quelques minutes, puis vérifiez le code avec votre enseignant.",
  "Too many new accounts were created from this network recently. Ask your teacher for help or try again later.": "Trop de comptes ont été créés récemment depuis ce réseau. Demandez de l’aide à votre enseignant ou réessayez plus tard.",
  "Several schools were registered from this network in the last hour. Wait an hour and try again.": "Plusieurs écoles ont été inscrites depuis ce réseau au cours de la dernière heure. Attendez une heure et réessayez.",
  "That class code is not valid, or the class is not accepting new learners. Check the code with your teacher.": "Ce code de classe n’est pas valide, ou la classe n’accepte plus de nouveaux élèves. Vérifiez le code avec votre enseignant.",
  "Only student accounts can join a class with a code.": "Seuls les comptes d’élève peuvent rejoindre une classe avec un code.",
  "This class belongs to a different school from your account. Ask your teacher to check the code.": "Cette classe appartient à une autre école que votre compte. Demandez à votre enseignant de vérifier le code.",
  "An account already uses this email. Sign in first, then join the class from your dashboard.": "Un compte utilise déjà cette adresse e-mail. Connectez-vous d’abord, puis rejoignez la classe depuis votre tableau de bord.",
  "Enter your name (at least 2 characters).": "Saisissez votre nom (au moins 2 caractères).",
  "Name must be 80 characters or fewer.": "Le nom doit faire 80 caractères au plus.",
  "Enter a valid email address.": "Saisissez une adresse e-mail valide.",
  "Password must be at least 12 characters. A short sentence works well.": "Le mot de passe doit faire au moins 12 caractères. Une courte phrase fonctionne bien.",
  "Password must be 200 characters or fewer.": "Le mot de passe doit faire 200 caractères au plus.",
  "The two passwords do not match.": "Les deux mots de passe ne correspondent pas.",
  "Choose a less predictable password.": "Choisissez un mot de passe moins prévisible.",
  "Your password must not contain your email name.": "Votre mot de passe ne doit pas contenir le nom de votre adresse e-mail.",
  "Enter the school's full name.": "Saisissez le nom complet de l’école.",
  "Enter the town or city of the school.": "Saisissez la ville ou la localité de l’école.",
  "Choose the country of the school.": "Choisissez le pays de l’école.",
  "Choose the language of the school.": "Choisissez la langue de l’école.",
  "Choose the school's time zone.": "Choisissez le fuseau horaire de l’école.",
  "Choose the type of school.": "Choisissez le type d’école.",
  "Enter roughly how many learners will use STEMBuild (a whole number).": "Indiquez à peu près combien d’élèves utiliseront STEMBuild (un nombre entier).",
  "Enter your role at the school, for example ICT teacher.": "Indiquez votre fonction dans l’école, par exemple enseignant d’informatique.",
  "Enter a phone or WhatsApp number with the country code, for example +260 97 123 4567.": "Saisissez un numéro de téléphone ou WhatsApp avec l’indicatif du pays, par exemple +260 97 123 4567.",
  "Tick the box to confirm that the school has agreed to you registering it.": "Cochez la case pour confirmer que l’école a accepté que vous l’inscriviez.",
  "Tick the box to confirm that you have read the Privacy page.": "Cochez la case pour confirmer que vous avez lu la page Confidentialité.",
  "This email already has a STEMBuild account. Sign in with it, or use a different email for this school.": "Cette adresse e-mail a déjà un compte STEMBuild. Connectez-vous avec elle, ou utilisez une autre adresse pour cette école.",
  "A request with this email is already waiting. Sign in with this email and password to see where it stands.": "Une demande avec cette adresse e-mail est déjà en attente. Connectez-vous avec cette adresse et ce mot de passe pour voir où elle en est.",
};

const PT: Record<string, string> = {
  "Invalid email, username or password.": "E-mail, nome de utilizador ou palavra-passe incorretos.",
  "Sign-in is temporarily locked after repeated attempts. Try again later.": "O início de sessão está bloqueado por algum tempo depois de várias tentativas. Tente mais tarde.",
  "Too many unsuccessful sign-in attempts from this network. Wait a few minutes and try again.": "Demasiadas tentativas falhadas de início de sessão a partir desta rede. Espere alguns minutos e tente de novo.",
  "Too many incorrect class codes from this network. Wait a few minutes, then check the code with your teacher.": "Demasiados códigos de turma errados a partir desta rede. Espere alguns minutos e confirme o código com o seu professor.",
  "Too many new accounts were created from this network recently. Ask your teacher for help or try again later.": "Foram criadas demasiadas contas a partir desta rede recentemente. Peça ajuda ao seu professor ou tente mais tarde.",
  "Several schools were registered from this network in the last hour. Wait an hour and try again.": "Foram registadas várias escolas a partir desta rede na última hora. Espere uma hora e tente de novo.",
  "That class code is not valid, or the class is not accepting new learners. Check the code with your teacher.": "Esse código de turma não é válido, ou a turma não está a aceitar novos alunos. Confirme o código com o seu professor.",
  "Only student accounts can join a class with a code.": "Só as contas de aluno podem entrar numa turma com um código.",
  "This class belongs to a different school from your account. Ask your teacher to check the code.": "Esta turma pertence a uma escola diferente da sua conta. Peça ao seu professor que confirme o código.",
  "An account already uses this email. Sign in first, then join the class from your dashboard.": "Já existe uma conta com este e-mail. Inicie sessão primeiro e depois entre na turma a partir do seu painel.",
  "Enter your name (at least 2 characters).": "Escreva o seu nome (pelo menos 2 caracteres).",
  "Name must be 80 characters or fewer.": "O nome pode ter no máximo 80 caracteres.",
  "Enter a valid email address.": "Escreva um endereço de e-mail válido.",
  "Password must be at least 12 characters. A short sentence works well.": "A palavra-passe tem de ter pelo menos 12 caracteres. Uma frase curta funciona bem.",
  "Password must be 200 characters or fewer.": "A palavra-passe pode ter no máximo 200 caracteres.",
  "The two passwords do not match.": "As duas palavras-passe não coincidem.",
  "Choose a less predictable password.": "Escolha uma palavra-passe menos previsível.",
  "Your password must not contain your email name.": "A palavra-passe não pode conter o nome do seu e-mail.",
  "Enter the school's full name.": "Escreva o nome completo da escola.",
  "Enter the town or city of the school.": "Escreva a cidade ou localidade da escola.",
  "Choose the country of the school.": "Escolha o país da escola.",
  "Choose the language of the school.": "Escolha a língua da escola.",
  "Choose the school's time zone.": "Escolha o fuso horário da escola.",
  "Choose the type of school.": "Escolha o tipo de escola.",
  "Enter roughly how many learners will use STEMBuild (a whole number).": "Indique aproximadamente quantos alunos vão usar o STEMBuild (um número inteiro).",
  "Enter your role at the school, for example ICT teacher.": "Indique a sua função na escola, por exemplo professor de TIC.",
  "Enter a phone or WhatsApp number with the country code, for example +260 97 123 4567.": "Escreva um número de telefone ou WhatsApp com o indicativo do país, por exemplo +258 84 123 4567.",
  "Tick the box to confirm that the school has agreed to you registering it.": "Assinale a caixa para confirmar que a escola concordou que a registasse.",
  "Tick the box to confirm that you have read the Privacy page.": "Assinale a caixa para confirmar que leu a página de Privacidade.",
  "This email already has a STEMBuild account. Sign in with it, or use a different email for this school.": "Este e-mail já tem uma conta no STEMBuild. Inicie sessão com ele, ou use outro e-mail para esta escola.",
  "A request with this email is already waiting. Sign in with this email and password to see where it stands.": "Já há um pedido com este e-mail à espera. Inicie sessão com este e-mail e esta palavra-passe para ver em que ponto está.",
};

export const FORM_ERRORS: Record<Exclude<Locale, "en">, Record<string, string>> = { fr: FR, pt: PT };

/** The message in the visitor's language. Keeps a rate limiter's "(about N minutes)" ending, translated. */
export function localizeError(message: string | undefined, locale: Locale): string | undefined {
  if (!message || locale === "en") return message;
  const wait = message.match(/^(.*) \(about (\d+) minutes?\)$/);
  const base = wait ? wait[1] : message;
  const text = FORM_ERRORS[locale][base] ?? base;
  if (!wait) return text;
  const n = Number(wait[2]);
  const about = locale === "fr" ? `(environ ${n} minute${n === 1 ? "" : "s"})` : `(cerca de ${n} minuto${n === 1 ? "" : "s"})`;
  return `${text} ${about}`;
}
