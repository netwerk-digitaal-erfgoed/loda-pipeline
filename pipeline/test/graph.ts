import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import type {Quad, Term} from '@rdfjs/types';
import {DataFactory, Parser, Store} from 'n3';

const rdfType = DataFactory.namedNode(
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
);

export async function readStore(file: string): Promise<Store> {
  const parser = new Parser({baseIRI: pathToFileURL(file).href});
  return new Store(parser.parse(await readFile(file, 'utf-8')));
}

export function isSubject(store: Store, term: Term): boolean {
  return store.countQuads(term, null, null, null) > 0;
}

/** The subjects of a record: the record itself and the IRIs minted from it. */
export function recordRoots(store: Store, record: string): Term[] {
  return store
    .getSubjects(null, null, null)
    .filter(
      subject =>
        subject.value === record || subject.value.startsWith(`${record}#`),
    );
}

/** The triples reachable from the roots. */
export function reachable(store: Store, roots: Term[]): Quad[] {
  const visited = new Set<string>();
  const queue = [...roots];
  const quads: Quad[] = [];
  while (queue.length > 0) {
    const node = queue.pop()!;
    const key = `${node.termType}:${node.value}`;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const quad of store.getQuads(node, null, null, null)) {
      quads.push(quad);
      if (
        quad.object.termType !== 'Literal' &&
        !quad.predicate.equals(rdfType)
      ) {
        queue.push(quad.object);
      }
    }
  }
  return quads;
}

export function describe(quad: Quad): string {
  const object =
    quad.object.termType === 'Literal'
      ? JSON.stringify(quad.object.value)
      : `<${quad.object.value}>`;
  return `<${quad.subject.value}> <${quad.predicate.value}> ${object}`;
}
