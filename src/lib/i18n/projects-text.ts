// Project titles, summaries and skills, and board descriptions, in French and Portuguese (English is in build-catalog.ts
// and hardware-images.ts). The building steps of each project stay in English for now.
// First drafts by the developer: to be reviewed by native speakers before wide use.
import { buildProjects, type BuildProject } from "@/lib/build-catalog";
import type { Locale } from "./locales";

type Text = { title: string; summary: string; skills: string[] };

export const PROJECT_TEXT: Record<Exclude<Locale, "en">, Record<string, Text>> = {
  fr: {
    "first-led": { title: "Mon premier circuit à LED", summary: "Découvrez la polarité, la limitation du courant et votre première sortie numérique.", skills: ["Polarité", "Câblage sur plaque d’essai", "Sortie numérique"] },
    "traffic-light": { title: "Feu de circulation", summary: "Utilisez trois LED pour créer une séquence minutée.", skills: ["Séquences", "Sorties numériques", "Temporisation"] },
    "button-light": { title: "Lumière à bouton-poussoir", summary: "Commandez une LED avec un bouton et découvrez l’entrée numérique.", skills: ["Entrée numérique", "Résistances de tirage", "Conditions"] },
    "light-detector": { title: "Détecteur de lumière automatique", summary: "Mesurez la lumière et allumez un voyant quand il fait sombre.", skills: ["Entrée analogique", "Pont diviseur de tension", "Seuils"] },
    "reaction-game": { title: "Jeu de temps de réaction", summary: "Créez un jeu simple avec une LED, un bouton et du code de temporisation.", skills: ["Temporisation", "Délai aléatoire", "Entrées et sorties"] },
    "door-alarm": { title: "Mini-alarme de porte ou de mouvement", summary: "Détectez un mouvement et donnez une alerte simple en basse tension.", skills: ["Capteurs numériques", "Changements d’état", "Alertes"] },
    "temperature-display": { title: "Affichage de la température", summary: "Lisez la température et affichez ou imprimez la mesure.", skills: ["Lecture d’un capteur numérique", "Unités", "Validation"] },
    "electronic-dice": { title: "Dé électronique", summary: "Tirez une valeur au hasard et affichez-la avec des LED ou un écran.", skills: ["Nombres aléatoires", "Tableaux", "Saisie de l’utilisateur"] },
    "smart-environment-monitor": { title: "Station de surveillance de l’environnement", summary: "Mesurez la température et l’humidité, interprétez les mesures et documentez les preuves.", skills: ["Intégration de capteurs", "Validation des données", "Preuves", "Dépannage"] },
    "ultrasonic-distance-lab": { title: "Labo de distance à ultrasons", summary: "Apprenez à utiliser le HC-SR04 en mesurant de vraies distances avant de monter le capteur sur un robot.", skills: ["Mesure de la durée d’impulsion", "Mesure de distance", "Validation du capteur"] },
    "servo-sweep-lab": { title: "Labo de balayage du servomoteur", summary: "Apprenez à commander un servomoteur et à l’alimenter en sécurité avant de l’utiliser pour orienter le capteur d’un robot.", skills: ["Commande d’un servomoteur", "Alimentation externe", "Masse commune"] },
    "motor-driver-test": { title: "Test du pilote de moteurs L298N", summary: "Apprenez à piloter un moteur à courant continu en sécurité avec un pont en H avant de câbler une voiture robot complète.", skills: ["Commande d’un pont en H", "Alimentation des moteurs", "Logique de sens", "Masse commune"] },
    "plant-monitor": { title: "Moniteur de plante intelligent", summary: "Mesurez l’humidité du sol et créez un indicateur simple de l’état de la plante.", skills: ["Étalonnage", "Mesure analogique", "Seuils"] },
    "smart-dustbin": { title: "Poubelle intelligente", summary: "Détectez un objet qui approche et ouvrez un couvercle avec un servomoteur.", skills: ["Mesure de distance", "Commande d’un servomoteur", "Logique d’états"] },
    "parking-assistant": { title: "Aide au stationnement", summary: "Utilisez la distance pour commander des signaux de proximité visuels et sonores.", skills: ["Mesure de distance", "Mise à l’échelle", "Alertes"] },
    "room-light": { title: "Éclairage automatique de pièce", summary: "Combinez la détection de lumière et de mouvement pour décider quand allumer un voyant.", skills: ["Plusieurs capteurs", "Logique booléenne", "Économie d’énergie"] },
    "water-level-monitor": { title: "Moniteur de niveau d’eau", summary: "Détectez le contact ou le niveau de l’eau dans un montage basse tension surveillé.", skills: ["Mesure analogique et numérique", "Sécurité", "Étalonnage"] },
    "bluetooth-car": { title: "Voiture commandée par Bluetooth", summary: "Pilotez un robot à deux moteurs avec des commandes série sans fil.", skills: ["Pilote de moteurs", "UART et Bluetooth", "Traitement des commandes", "Arrêt de sécurité"] },
    "obstacle-robot": { title: "Robot qui évite les obstacles", summary: "Combinez la mesure de distance et la commande des moteurs pour créer un robot autonome.", skills: ["Intégration robotique", "Mesure de distance", "Commande des moteurs", "Débogage"] },
    "line-follower": { title: "Robot suiveur de ligne", summary: "Utilisez des capteurs de réflexion pour guider un robot le long d’une piste.", skills: ["Étalonnage", "Commande par rétroaction", "Direction par les moteurs"] },
    "weather-station": { title: "Mini station météo", summary: "Combinez des capteurs d’environnement, un affichage et, si vous le souhaitez, l’enregistrement des données.", skills: ["I2C", "Données environnementales", "Affichage", "Enregistrement"] },
    "connected-sensor-dashboard": { title: "Tableau de bord de capteurs connectés", summary: "Envoyez des mesures validées depuis une carte connectée vers le point d’accès d’une application.", skills: ["Architecture IoT", "JSON", "Validation", "Réseaux"] },
    "livestock-tracker": { title: "Prototype de suivi du bétail", summary: "Réunissez localisation, communication et budget d’énergie dans un prototype d’appareil de terrain.", skills: ["GPS", "Télémesure", "Budget d’énergie", "Conception pour le terrain"] },
    "assistive-distance-aid": { title: "Prototype d’aide à la perception des distances", summary: "Découvrez comment la détection et le retour d’information peuvent servir un projet d’aide technique.", skills: ["Conception d’aides techniques", "Facteurs humains", "Détection", "Sécurité"] },
  },
  pt: {
    "first-led": { title: "O meu primeiro circuito com LED", summary: "Aprenda polaridade, limitação de corrente e a sua primeira saída digital.", skills: ["Polaridade", "Ligações na placa de ensaio", "Saída digital"] },
    "traffic-light": { title: "Semáforo", summary: "Use três LED para criar uma sequência temporizada.", skills: ["Sequências", "Saídas digitais", "Temporização"] },
    "button-light": { title: "Luz com botão de pressão", summary: "Controle um LED com um botão e aprenda a entrada digital.", skills: ["Entrada digital", "Resistências de pull-up e pull-down", "Lógica condicional"] },
    "light-detector": { title: "Detetor de luz automático", summary: "Meça a luz e acenda um indicador quando escurecer.", skills: ["Entrada analógica", "Divisor de tensão", "Limiares"] },
    "reaction-game": { title: "Jogo de tempo de reação", summary: "Use um LED, um botão e código de temporização para fazer um jogo simples.", skills: ["Temporização", "Atraso aleatório", "Entradas e saídas"] },
    "door-alarm": { title: "Mini-alarme de porta ou de movimento", summary: "Detete movimento e dê um alerta simples em baixa tensão.", skills: ["Sensores digitais", "Mudanças de estado", "Alertas"] },
    "temperature-display": { title: "Mostrador de temperatura", summary: "Leia a temperatura e mostre ou imprima a medição.", skills: ["Leitura de um sensor digital", "Unidades", "Validação"] },
    "electronic-dice": { title: "Dado eletrónico", summary: "Gere um valor aleatório e mostre-o com LED ou num ecrã.", skills: ["Números aleatórios", "Vetores", "Entrada do utilizador"] },
    "smart-environment-monitor": { title: "Estação de monitorização ambiental", summary: "Meça a temperatura e a humidade, interprete as leituras e documente as evidências.", skills: ["Integração de sensores", "Validação de dados", "Evidências", "Resolução de problemas"] },
    "ultrasonic-distance-lab": { title: "Laboratório de distância por ultrassons", summary: "Aprenda a usar o HC-SR04 a medir distâncias reais antes de montar o sensor num robô.", skills: ["Medição da duração de impulsos", "Medição de distâncias", "Validação do sensor"] },
    "servo-sweep-lab": { title: "Laboratório de varrimento com servomotor", summary: "Aprenda a controlar um servomotor e a alimentá-lo em segurança antes de o usar para orientar o sensor de um robô.", skills: ["Controlo de servomotores", "Alimentação externa", "Massa comum"] },
    "motor-driver-test": { title: "Teste do controlador de motores L298N", summary: "Aprenda a controlar um motor de corrente contínua em segurança com uma ponte H antes de ligar um carro robô completo.", skills: ["Controlo de uma ponte H", "Alimentação dos motores", "Lógica de sentido", "Massa comum"] },
    "plant-monitor": { title: "Monitor inteligente de plantas", summary: "Meça a humidade do solo e crie um indicador simples do estado da planta.", skills: ["Calibração", "Medição analógica", "Limiares"] },
    "smart-dustbin": { title: "Caixote do lixo inteligente", summary: "Detete um objeto a aproximar-se e abra uma tampa com um servomotor.", skills: ["Medição de distâncias", "Controlo de servomotores", "Lógica de estados"] },
    "parking-assistant": { title: "Assistente de estacionamento", summary: "Use a distância para controlar avisos de proximidade visuais e sonoros.", skills: ["Medição de distâncias", "Mapeamento de valores", "Alertas"] },
    "room-light": { title: "Luz automática de sala", summary: "Combine a deteção de luz e de movimento para decidir quando acender um indicador.", skills: ["Vários sensores", "Lógica booleana", "Poupança de energia"] },
    "water-level-monitor": { title: "Monitor do nível da água", summary: "Detete o contacto ou o nível da água numa montagem de baixa tensão supervisionada.", skills: ["Medição analógica e digital", "Segurança", "Calibração"] },
    "bluetooth-car": { title: "Carro controlado por Bluetooth", summary: "Conduza um robô de dois motores com comandos série sem fios.", skills: ["Controlador de motores", "UART e Bluetooth", "Tratamento de comandos", "Paragem de segurança"] },
    "obstacle-robot": { title: "Robô que evita obstáculos", summary: "Combine a medição de distâncias e o controlo de motores para fazer um robô autónomo.", skills: ["Integração robótica", "Medição de distâncias", "Controlo de motores", "Depuração"] },
    "line-follower": { title: "Robô seguidor de linha", summary: "Use sensores de reflexão para guiar um robô ao longo de uma pista.", skills: ["Calibração", "Controlo por realimentação", "Direção com os motores"] },
    "weather-station": { title: "Mini estação meteorológica", summary: "Combine sensores ambientais, um ecrã e, se quiser, o registo de dados.", skills: ["I2C", "Dados ambientais", "Ecrã", "Registo de dados"] },
    "connected-sensor-dashboard": { title: "Painel de sensores ligados", summary: "Envie leituras validadas de uma placa ligada à Internet para o ponto de acesso de uma aplicação.", skills: ["Arquitetura IoT", "JSON", "Validação", "Redes"] },
    "livestock-tracker": { title: "Protótipo de rastreio de gado", summary: "Junte localização, comunicação e orçamento de energia num protótipo de aparelho de campo.", skills: ["GPS", "Telemetria", "Orçamento de energia", "Conceção para o campo"] },
    "assistive-distance-aid": { title: "Protótipo de apoio à perceção de distâncias", summary: "Explore como a deteção e o retorno de informação podem apoiar a ideia de um produto de apoio.", skills: ["Conceção de produtos de apoio", "Fatores humanos", "Deteção", "Segurança"] },
  },
};

export const BOARD_TEXT: Record<Exclude<Locale, "en">, Record<string, string>> = {
  fr: {
    "arduino-uno": "L’électronique et vos premiers circuits.",
    "arduino-nano": "Projets compacts et montages sur plaque d’essai.",
    esp32: "Capteurs connectés et projets IoT.",
    "raspberry-pi-pico": "Programmation de microcontrôleur et GPIO.",
    "bbc-microbit": "Projets interactifs et programmation créative.",
    stm32: "Systèmes embarqués et projets propres à la carte.",
  },
  pt: {
    "arduino-uno": "Eletrónica e os seus primeiros circuitos.",
    "arduino-nano": "Projetos compactos e montagens em placa de ensaio.",
    esp32: "Sensores ligados e projetos de IoT.",
    "raspberry-pi-pico": "Programação de microcontroladores e GPIO.",
    "bbc-microbit": "Projetos interativos e programação criativa.",
    stm32: "Sistemas embebidos e projetos específicos da placa.",
  },
};

/** A project with its title, summary and skills in the visitor's language. Everything else (steps, parts) stays as it is. */
export function localProject(p: BuildProject, locale: Locale): BuildProject {
  const t = locale === "en" ? undefined : PROJECT_TEXT[locale][p.slug];
  return t ? { ...p, ...t } : p;
}
export const localProjects = (locale: Locale) => buildProjects.map((p) => localProject(p, locale));
export const boardText = (id: string, english: string, locale: Locale) => (locale === "en" ? english : BOARD_TEXT[locale][id] ?? english);
