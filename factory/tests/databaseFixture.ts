import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function inventory(file: string) {
  const db = new DatabaseSync(file);

  try {
    db.exec(`
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item TEXT NOT NULL,
        quantity INTEGER,
        price INTEGER,
        total INTEGER GENERATED ALWAYS AS (quantity * price) STORED,
        remaining INTEGER GENERATED ALWAYS AS (120 - quantity) VIRTUAL
      );
      WITH RECURSIVE items(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM items WHERE n<106)
      INSERT INTO orders (item,quantity,price)
        SELECT CASE WHEN n=104 THEN 'Summer citrus' ELSE
          CASE n%4 WHEN 0 THEN 'Bartlett pear' WHEN 1 THEN 'Gala apple' WHEN 2 THEN 'Valencia orange' ELSE 'Yellow peach' END END,
          n,7 FROM items;
      CREATE TABLE "quoted ""fruit""" ("one ""column""" TEXT, code INTEGER, raw BLOB, note TEXT, kind TEXT, label TEXT);
      INSERT INTO "quoted ""fruit""" VALUES ('=1+1',9223372036854775807,x'102030',NULL,'NULL','field, report');
      CREATE TABLE seasonal (id INTEGER, variety TEXT);
      CREATE TABLE wide (${Array.from({ length: 53 }, (_, i) => "field" + (i + 1) + " INTEGER").join(",")});
      INSERT INTO wide(field53) VALUES(4253);
      CREATE VIEW reports AS SELECT item FROM orders;
    `);
  } finally {
    db.close();
  }

  return readFileSync(file);
}
