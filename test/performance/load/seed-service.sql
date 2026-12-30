-- 100,000 notes, 10 for each person
INSERT INTO notes ("userId", title, body, "wordCount", "createdAt")
SELECT ('00000000-0000-4000-8000-' || lpad((i % 10000 + 1)::text, 12, '0'))::uuid,
       'Note ' || i, repeat('Words of note ' || i || '. ', 20), 80, now() - i * interval '1 minute'
FROM generate_series(1, 100000) i;
VACUUM ANALYZE;
