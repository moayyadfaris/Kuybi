-- 10,000 people, 100,000 published stories (about 1.5 KB of text each) in 20 categories
INSERT INTO users (id, name, email, "passwordHash", primary_role_id, "isActive", "isVerified", "isEmailVerified")
SELECT ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'Person ' || i,
       'person' || i || '@example.com', :'hash', (SELECT id FROM roles WHERE name = 'user'), true, true, true
FROM generate_series(1, 10000) i;

INSERT INTO categories (id, name, slug, "isActive")
SELECT ('00000000-0000-4000-9000-' || lpad(i::text, 12, '0'))::uuid, 'Category ' || i, 'category-' || i, true
FROM generate_series(1, 20) i;

INSERT INTO stories (title, details, "userId", "createdBy", status, "createdAt")
SELECT 'Story ' || i, repeat('Words of story ' || i || '. ', 70), u, u, 'PUBLISHED', now() - i * interval '1 minute'
FROM generate_series(1, 100000) i,
     LATERAL (SELECT ('00000000-0000-4000-8000-' || lpad((i % 10000 + 1)::text, 12, '0'))::uuid AS u) p;

INSERT INTO story_categories ("storyId", "categoryId")
SELECT id, ('00000000-0000-4000-9000-' || lpad((id % 20 + 1)::text, 12, '0'))::uuid FROM stories;
VACUUM ANALYZE;
