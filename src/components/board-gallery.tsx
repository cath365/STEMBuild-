import { boards } from "@/lib/hardware-images";
import { HardwareImage } from "@/components/hardware-image";
import { boardText } from "@/lib/i18n/projects-text";
import { getMessages } from "@/lib/i18n/server";

export async function BoardGallery() {
  const { locale, t: { gallery: g } } = await getMessages();
  return <section id="boards" className="container board-gallery" aria-labelledby="boards-heading">
    <div className="section-heading"><div><h2 id="boards-heading">{g.title}</h2><p>{g.lead}</p></div></div>
    <div className="board-grid">{boards.map((board) => <article className="board-card" key={board.id}><HardwareImage name={board.name} /><div><h3>{board.name}</h3><p className="small muted">{boardText(board.id, board.description, locale)}</p></div></article>)}</div>
    <details className="image-credits"><summary>{g.credits}</summary><ul>{boards.map((board) => <li key={board.id}><a href={board.source} target="_blank" rel="noreferrer">{board.name}</a> {g.by} {board.artist}, <a href={board.licenseUrl} target="_blank" rel="noreferrer">{board.license}</a>. {g.unedited}</li>)}</ul></details>
  </section>;
}
