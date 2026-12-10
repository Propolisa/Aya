// BERT's uncased WordPiece tokenizer (DistilBERT's vocab.txt), as the text encoder was trained with: input ids and mask.
const MAX = 64;

export function tokenizer(vocabText) {
  const vocab = new Map(vocabText.split(/\r?\n/).map((w, i) => [w, i]));
  const piece = (word) => {
    const out = [];
    for (let start = 0; start < word.length;) {
      let end = word.length, id;
      for (; end > start; end--) if ((id = vocab.get((start ? '##' : '') + word.slice(start, end))) !== undefined) break;
      if (end === start) return [vocab.get('[UNK]')];
      out.push(id); start = end;
    }
    return out;
  };
  return (text) => {
    const words = text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').split(/(\p{P}|\p{S})|\s+/u).filter(Boolean);
    const ids = [vocab.get('[CLS]'), ...words.flatMap(piece).slice(0, MAX - 2), vocab.get('[SEP]')];
    return { ids, mask: ids.map(() => 1) };
  };
}
