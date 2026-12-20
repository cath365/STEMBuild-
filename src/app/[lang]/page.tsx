import Image from "next/image";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { BoardGallery } from "@/components/board-gallery";
import { ArrowRightIcon, BoxIcon, CalculatorIcon, ChartIcon, ChipIcon, ClipboardIcon, LogicIcon, MultimeterIcon, OfflineIcon, ScopeIcon, SparkIcon, UsbIcon } from "@/components/icons";
import { buildProjects } from "@/lib/build-catalog";
import { fill } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/server";
import { localProject } from "@/lib/i18n/projects-text";
import styles from "../home.module.css";

const featuredSlugs = ["first-led", "button-light", "traffic-light", "light-detector", "smart-environment-monitor", "plant-monitor", "obstacle-robot", "weather-station"];
const featured = featuredSlugs.map((slug) => buildProjects.find((project) => project.slug === slug)).filter((project): project is NonNullable<typeof project> => Boolean(project));
const boardCount = new Set(buildProjects.flatMap((project) => project.boards)).size;

export default async function Home() {
  const { locale, t: { home: h, projects: p } } = await getMessages();
  const startPaths = [
    { icon: BoxIcon, title: h.pathGuidedTitle, body: h.pathGuidedBody, href: "/projects", cta: h.pathGuidedCta },
    { icon: MultimeterIcon, title: h.pathVirtualTitle, body: h.pathVirtualBody, href: "/tools", cta: h.pathVirtualCta },
    { icon: ChipIcon, title: h.pathPartsTitle, body: h.pathPartsBody, href: "/components", cta: h.pathPartsCta },
  ];
  const labTools = [
    { icon: CalculatorIcon, name: h.toolCalculators, detail: h.toolCalculatorsDetail, href: "/tools/calculators" },
    { icon: MultimeterIcon, name: h.toolBench, detail: h.toolBenchDetail, href: "/tools/multimeter" },
    { icon: LogicIcon, name: h.toolLogic, detail: h.toolLogicDetail, href: "/tools/logic" },
    { icon: ChipIcon, name: h.toolArduino, detail: h.toolArduinoDetail, href: "/tools/virtual-arduino" },
    { icon: ScopeIcon, name: h.toolScope, detail: h.toolScopeDetail, href: "/tools/oscilloscope" },
    { icon: UsbIcon, name: h.toolMonitor, detail: h.toolMonitorDetail, href: "/hardware-monitor" },
  ];
  const topics = [
    { className: "electronics", area: h.electronicsArea, title: h.electronicsTitle, body: h.electronicsBody, lessons: h.electronicsLessons, href: "/login", label: fill(h.signInToLearnAbout, { topic: h.electronicsTitle }), cta: h.signInToLearn },
    { className: "programming", area: h.programmingArea, title: h.programmingTitle, body: h.programmingBody, lessons: h.programmingLessons, href: "/login", label: fill(h.signInToLearnAbout, { topic: h.programmingTitle }), cta: h.signInToLearn },
    { className: "sensors", area: h.sensorsArea, title: h.sensorsTitle, body: h.sensorsBody, lessons: h.sensorsLessons, href: "/showcase/smart-environment-monitor", label: h.sensorsLabel, cta: h.sensorsCta },
    { className: "robotics", area: h.roboticsArea, title: h.roboticsTitle, body: h.roboticsBody, lessons: h.roboticsLessons, href: "/learning-paths/first-robot", label: h.roboticsLabel, cta: h.roboticsCta },
  ];
  const teacherFeatures = [
    { icon: ClipboardIcon, title: h.featAssessTitle, body: h.featAssessBody },
    { icon: ChartIcon, title: h.featAnalyticsTitle, body: h.featAnalyticsBody },
    { icon: SparkIcon, title: h.featCoachTitle, body: h.featCoachBody },
    { icon: OfflineIcon, title: h.featOfflineTitle, body: h.featOfflineBody },
  ];
  return <div className={styles.home}>
    <a className={styles.skipLink} href="#main">{h.skip}</a>
    <PublicHeader />
    <main id="main">
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={`container ${styles.heroGrid}`}>
          <div className={styles.heroCopy}>
            <p className={styles.heroKicker}>{h.kicker}</p>
            <h1 id="hero-title">{h.title}</h1>
            <p className={styles.heroLead}>{h.lead}</p>
            <div className={styles.heroActions}>
              <Link className={styles.primaryButton} href="/projects">{h.startProject} <ArrowRightIcon className={styles.buttonIcon} /></Link>
              <Link className={styles.secondaryButton} href="/workshop">{h.design}</Link>
              <Link className={styles.secondaryButton} href="/3d-lab">{h.launch3d}</Link>
            </div>
            <dl className={styles.heroFacts}>
              <div><dt>{h.factProjects}</dt><dd>{buildProjects.length}</dd></div>
              <div><dt>{h.factBoards}</dt><dd>{boardCount}</dd></div>
              <div><dt>{h.factTools}</dt><dd>{labTools.length}</dd></div>
            </dl>
          </div>
          <figure className={styles.heroFigure}>
            <div className={styles.photoFrame}><Image src="/electronics-workbench.jpg" alt={h.photoAlt} fill sizes="(max-width: 900px) 100vw, 560px" preload /></div>
            <figcaption>{h.photoCaption}</figcaption>
          </figure>
        </div>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="start-title">
        <div className="section-heading"><div><h2 id="start-title">{h.startTitle}</h2><p>{h.startLead}</p></div></div>
        <div className={styles.startGrid}>
          {startPaths.map(({ icon: Icon, title, body, href, cta }) => <Link key={href} href={href} className={styles.startCard}>
            <span className="icon-tile"><Icon /></span>
            <h3>{title}</h3>
            <p>{body}</p>
            <span className={styles.cardCta}>{cta} <ArrowRightIcon className={styles.ctaIcon} /></span>
          </Link>)}
        </div>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="projects-title">
        <div className="section-heading"><div><h2 id="projects-title">{h.projectsTitle}</h2><p>{h.projectsLead}</p></div><Link className="text-link" href="/projects">{fill(h.allProjects, { count: buildProjects.length })}</Link></div>
        <div className={styles.projectGrid}>
          {featured.map((project) => localProject(project, locale)).map((project) => <Link key={project.slug} href={`/build/${project.slug}`} className={styles.projectCard}>
            <span className={styles.projectMeta}>{p.levels[project.level]} · {p.areas[project.area]}</span>
            <h3>{project.title}</h3>
            <p>{project.summary}</p>
            <span className={styles.projectFoot}><span>{fill(h.minutes, { count: project.minutes })}</span><span>{fill(h.boards, { count: project.boards.length })}</span></span>
          </Link>)}
        </div>
      </section>

      <section className={styles.labBand} aria-labelledby="lab-title">
        <div className={`container ${styles.labGrid}`}>
          <div>
            <h2 id="lab-title">{h.labTitle}</h2>
            <p>{h.labLead}</p>
            <Link className="btn btn-primary" href="/tools">{h.labCta}</Link>
          </div>
          <ul className={styles.toolList}>
            {labTools.map(({ icon: Icon, name, detail, href }) => <li key={href}><Link href={href}><span className="icon-tile"><Icon /></span><span><strong>{name}</strong><span>{detail}</span></span><ArrowRightIcon className={styles.rowArrow} /></Link></li>)}
          </ul>
        </div>
      </section>

      <section id="topics" className={`container ${styles.section}`} aria-labelledby="topics-title">
        <div className="section-heading"><div><h2 id="topics-title">{h.topicsTitle}</h2><p>{h.topicsLead}</p></div><Link className="text-link" href="/components">{h.componentLibrary}</Link></div>
        <div className={styles.topicGrid}>
          {topics.map((topic) => <article key={topic.title} className={`${styles.topicCard} ${styles[topic.className]}`}>
            <span className={styles.projectMeta}>{topic.area}</span>
            <h3>{topic.title}</h3>
            <p>{topic.body}</p>
            <ul>{topic.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
            <Link href={topic.href} aria-label={topic.label} className={styles.cardCta}>{topic.cta} <ArrowRightIcon className={styles.ctaIcon} /></Link>
          </article>)}
        </div>
      </section>

      <BoardGallery />

      <section id="teachers" className={styles.teacherBand} aria-labelledby="teacher-title">
        <div className={`container ${styles.teacherGrid}`}>
          <div>
            <h2 id="teacher-title">{h.teacherTitle}</h2>
            <p>{h.teacherLead}</p>
            <Link className="btn" href="/teachers">{h.teacherCta}</Link>
          </div>
          <div className={styles.teacherFeatures}>
            {teacherFeatures.map(({ icon: Icon, title, body }) => <div key={title}><span className="icon-tile"><Icon /></span><h3>{title}</h3><p>{body}</p></div>)}
          </div>
        </div>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
