import type { ReactNode } from "react";
import { inline } from "@/components/Layout";

/**
 * Renders a page's approved copy in its array order. The owner reorders or
 * edits sections in the Studio without touching code, so this maps over the
 * array and never looks sections up by id.
 */

export type CopyItem = { title?: string; body?: string; text?: string };
export type CopyTable = {
  caption?: string;
  columns?: string[];
  rows?: { cells: string[] }[];
};
export type CopySection = {
  id: string;
  title: string;
  body?: string;
  items?: CopyItem[];
  steps?: CopyItem[];
  table?: CopyTable;
};
export type CopyFaqEntry = { question: string; answer: string };

function paragraphs(body: string | undefined): ReactNode {
  if (!body) return null;
  return body.split("\n\n").map((paragraph, index) => (
    <p key={index}>{inline(paragraph)}</p>
  ));
}

function List({ items, ordered }: { items?: CopyItem[]; ordered?: boolean }) {
  if (!items?.length) return null;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className="ss-points">
      {items.map((item, index) => (
        <li key={index}>
          <p>
            {item.title ? <strong className="ss-points__title">{item.title}</strong> : null}
            {item.title && (item.body || item.text) ? " " : null}
            {item.body || item.text ? inline(item.body ?? item.text ?? "") : null}
          </p>
        </li>
      ))}
    </Tag>
  );
}

function Table({ table }: { table?: CopyTable }) {
  if (!table?.columns || !table.rows?.length) return null;
  return (
    <div className="ss-scroll">
      <table className="ss-table">
        {table.caption ? <caption>{inline(table.caption)}</caption> : null}
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th key={index} scope="col">{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index}>
              {row.cells.map((cell, cellIndex) => (
                <td key={cellIndex}>{inline(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CopySectionBlock({ section }: { section: CopySection }) {
  return (
    <section className="ss-section" id={section.id}>
      <div className="ss-container">
        <div className="ss-head">
          <h2 className="ss-section__title">{section.title}</h2>
        </div>
        <div className="ss-body">
          <div className="ss-flow">
            {paragraphs(section.body)}
            <Table table={section.table} />
            <List items={section.items} />
            <List items={section.steps} ordered />
          </div>
        </div>
      </div>
    </section>
  );
}

export function CopySections({ sections }: { sections: CopySection[] }) {
  return <>{sections.map((section) => <CopySectionBlock key={section.id} section={section} />)}</>;
}

export function CopyFaq({ faq, id = "faq" }: { faq?: CopyFaqEntry[]; id?: string }) {
  if (!faq?.length) return null;
  return (
    <section className="ss-section" id={id}>
      <h2 className="ss-section__title">Frequently asked questions</h2>
      <div className="ss-faq">
        {faq.map((entry, index) => (
          <details className="ss-faq__item" key={index}>
            <summary>{entry.question}</summary>
            <div className="ss-faq__answer">{paragraphs(entry.answer)}</div>
          </details>
        ))}
      </div>
    </section>
  );
}

