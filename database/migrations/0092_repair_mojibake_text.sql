-- Repair text stored with "mojibake": UTF-8 that was read as Windows-1252 once and saved again, so
-- "’" became "â€™" and "é" became "Ã©". It came from source files in the 0.1 development snapshot
-- (fixed in code since) that platform_template_defaults copied on first read; every new website then
-- copied those defaults. This only rewrites the exact garbled sequences below, which cannot occur in
-- correctly stored text, and leaves everything else (including Amharic and other scripts) untouched.
CREATE FUNCTION pg_temp.habesha_repair_mojibake(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  pair text[];
  result text := value;
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[
    ['â€˜', '‘'],
    ['â€™', '’'],
    ['â€š', '‚'],
    ['â€œ', '“'],
    [E'â€\u009d', '”'],
    ['â€ž', '„'],
    ['â€“', '–'],
    ['â€”', '—'],
    ['â€¦', '…'],
    ['â€¢', '•'],
    ['â€ ', '†'],
    ['â€¡', '‡'],
    ['â€°', '‰'],
    ['â€¹', '‹'],
    ['â€º', '›'],
    ['â‚¬', '€'],
    ['â„¢', '™'],
    ['Â ', ' '],
    ['Â¡', '¡'],
    ['Â¢', '¢'],
    ['Â£', '£'],
    ['Â¤', '¤'],
    ['Â¥', '¥'],
    ['Â¦', '¦'],
    ['Â§', '§'],
    ['Â¨', '¨'],
    ['Â©', '©'],
    ['Âª', 'ª'],
    ['Â«', '«'],
    ['Â¬', '¬'],
    ['Â­', '­'],
    ['Â®', '®'],
    ['Â¯', '¯'],
    ['Â°', '°'],
    ['Â±', '±'],
    ['Â²', '²'],
    ['Â³', '³'],
    ['Â´', '´'],
    ['Âµ', 'µ'],
    ['Â¶', '¶'],
    ['Â·', '·'],
    ['Â¸', '¸'],
    ['Â¹', '¹'],
    ['Âº', 'º'],
    ['Â»', '»'],
    ['Â¼', '¼'],
    ['Â½', '½'],
    ['Â¾', '¾'],
    ['Â¿', '¿'],
    ['Ã€', 'À'],
    [E'Ã\u0081', 'Á'],
    ['Ã‚', 'Â'],
    ['Ãƒ', 'Ã'],
    ['Ã„', 'Ä'],
    ['Ã…', 'Å'],
    ['Ã†', 'Æ'],
    ['Ã‡', 'Ç'],
    ['Ãˆ', 'È'],
    ['Ã‰', 'É'],
    ['ÃŠ', 'Ê'],
    ['Ã‹', 'Ë'],
    ['ÃŒ', 'Ì'],
    [E'Ã\u008d', 'Í'],
    ['ÃŽ', 'Î'],
    [E'Ã\u008f', 'Ï'],
    [E'Ã\u0090', 'Ð'],
    ['Ã‘', 'Ñ'],
    ['Ã’', 'Ò'],
    ['Ã“', 'Ó'],
    ['Ã”', 'Ô'],
    ['Ã•', 'Õ'],
    ['Ã–', 'Ö'],
    ['Ã—', '×'],
    ['Ã˜', 'Ø'],
    ['Ã™', 'Ù'],
    ['Ãš', 'Ú'],
    ['Ã›', 'Û'],
    ['Ãœ', 'Ü'],
    [E'Ã\u009d', 'Ý'],
    ['Ãž', 'Þ'],
    ['ÃŸ', 'ß'],
    ['Ã ', 'à'],
    ['Ã¡', 'á'],
    ['Ã¢', 'â'],
    ['Ã£', 'ã'],
    ['Ã¤', 'ä'],
    ['Ã¥', 'å'],
    ['Ã¦', 'æ'],
    ['Ã§', 'ç'],
    ['Ã¨', 'è'],
    ['Ã©', 'é'],
    ['Ãª', 'ê'],
    ['Ã«', 'ë'],
    ['Ã¬', 'ì'],
    ['Ã­', 'í'],
    ['Ã®', 'î'],
    ['Ã¯', 'ï'],
    ['Ã°', 'ð'],
    ['Ã±', 'ñ'],
    ['Ã²', 'ò'],
    ['Ã³', 'ó'],
    ['Ã´', 'ô'],
    ['Ãµ', 'õ'],
    ['Ã¶', 'ö'],
    ['Ã·', '÷'],
    ['Ã¸', 'ø'],
    ['Ã¹', 'ù'],
    ['Ãº', 'ú'],
    ['Ã»', 'û'],
    ['Ã¼', 'ü'],
    ['Ã½', 'ý'],
    ['Ã¾', 'þ'],
    ['Ã¿', 'ÿ'],
    ['Å’', 'Œ'],
    ['Å“', 'œ'],
    ['Å ', 'Š'],
    ['Å¡', 'š'],
    ['Å½', 'Ž'],
    ['Å¾', 'ž'],
    ['Å¸', 'Ÿ'],
    ['Æ’', 'ƒ']
  ]::text[][] LOOP
    result := replace(result, pair[1], pair[2]);
  END LOOP;
  RETURN result;
END
$$;

UPDATE public.platform_template_defaults
SET content = pg_temp.habesha_repair_mojibake(content::text)::jsonb
WHERE content::text ~ '[ÂÃâ]' AND pg_temp.habesha_repair_mojibake(content::text) <> content::text;

UPDATE public.website_drafts
SET content = pg_temp.habesha_repair_mojibake(content::text)::jsonb
WHERE content::text ~ '[ÂÃâ]' AND pg_temp.habesha_repair_mojibake(content::text) <> content::text;

-- Published versions and approval snapshots are immutable by design and keep their history as it was;
-- the next publish of a repaired draft replaces what visitors see.

DROP FUNCTION pg_temp.habesha_repair_mojibake(text);
