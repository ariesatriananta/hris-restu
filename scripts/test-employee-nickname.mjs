// Synthetic data only. Never reads .env/DATABASE_URL. Dedicated scratch server.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { reserveEmployeeNickname } from '../apps/api/src/lib/employee-nickname.ts'

const mysql = createRequire(new URL('../apps/api/package.json', import.meta.url))('mysql2/promise')
const database = `nickname_test_${randomUUID().replaceAll('-', '')}`
const options = { host: '127.0.0.1', port: 33587, user: 'root', connectTimeout: 3000 }
const admin = await mysql.createConnection(options)
const connections = []
let checks = 0
const pass = () => { checks++ }
async function connect() {
  const connection = await mysql.createConnection({ ...options, database })
  connections.push(connection)
  return connection
}
async function insert(connection, site, fullName) {
  const nickname = await reserveEmployeeNickname(connection, site, fullName)
  await connection.execute('INSERT INTO employees(current_site_id,full_name,nickname) VALUES(?,?,?)', [site, fullName, nickname])
  return nickname
}
try {
  await admin.query(`CREATE DATABASE ${database}`)
  await admin.query(`USE ${database}`)
  await admin.query('CREATE TABLE sites(id INT PRIMARY KEY) ENGINE=InnoDB')
  await admin.query(`CREATE TABLE employees(id INT AUTO_INCREMENT PRIMARY KEY,
    current_site_id INT NOT NULL,full_name VARCHAR(150),nickname VARCHAR(100),
    KEY site_index(current_site_id), FOREIGN KEY(current_site_id) REFERENCES sites(id)) ENGINE=InnoDB`)
  await admin.query('INSERT INTO sites VALUES(1),(2)')
  // Direct Owner SQL preserves the name, with no trigger or generator involved.
  await admin.query("INSERT INTO employees(current_site_id,full_name,nickname) VALUES(1,'Nama Legacy [4]','Nama Legacy [4]')")
  const main = await connect()
  await main.beginTransaction()
  assert.equal(await insert(main, 1, 'Nama Legacy'), 'Nama Legacy [5]')
  assert.equal(await insert(main, 1, 'Nama Legacy'), 'Nama Legacy [6]')
  await main.commit()
  pass()

  const workers = await Promise.all(Array.from({ length: 6 }, () => connect()))
  const generated = await Promise.all(workers.map(async connection => {
    await connection.beginTransaction()
    // Establish a stale consistent-read snapshot before waiting for the site gate.
    await connection.query('SELECT COUNT(*) FROM employees')
    const nickname = await insert(connection, 1, 'Nama Serentak')
    await connection.commit()
    return nickname
  }))
  assert.deepEqual(new Set(generated), new Set(['Nama Serentak', ...[2, 3, 4, 5, 6].map(n => `Nama Serentak [${n}]`)]))
  pass()

  await main.beginTransaction()
  assert.equal(await insert(main, 2, 'Nama Serentak'), 'Nama Serentak')
  await main.commit()
  pass()

  await main.beginTransaction()
  assert.equal(await insert(main, 1, 'Nama Serentak'), 'Nama Serentak [7]')
  await main.rollback()
  await main.beginTransaction()
  assert.equal(await insert(main, 1, 'Nama Serentak'), 'Nama Serentak [7]')
  await main.commit()
  pass()

  const [[legacy]] = await main.query('SELECT full_name,nickname FROM employees WHERE id=1')
  assert.deepEqual(legacy, { full_name: 'Nama Legacy [4]', nickname: 'Nama Legacy [4]' })
  pass()
  console.log(`PASS ${checks} isolated MariaDB checks: batch, concurrency/stale snapshots, site scope, rollback, legacy preservation`)
} finally {
  await Promise.all(connections.map(async connection => { await connection.rollback(); await connection.end() }))
  await admin.query(`DROP DATABASE ${database}`)
  await admin.end()
}
