// Retrieval: find which of your own words best fit a job description. Pure, no network.
// A Ranker takes the query and the candidates and returns candidate ids, best first. It is async so an embedding
// ranker (which has to call a model) can sit next to the offline ones behind the same type.
export type Doc = { id: string; text: string };

export type Ranker = (query: string, docs: readonly Doc[]) => Promise<string[]>;
