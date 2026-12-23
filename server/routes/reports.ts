import { Router } from 'express';
import { db } from '../db.ts';
import { audit, day, oneOf } from '../util.ts';
import { buildReport } from '../reports/build.ts';
import { toCsv, toExcel, toPdf } from '../reports/render.ts';
import { isLeader } from '../../shared/constants.ts';

export const reports = Router();

/** People the caller may filter by. */
reports.get('/people', async (req, res) => {
  res.json(isLeader(req.user.role)
    ? await db.all(`SELECT id, CONCAT(first_name,' ',last_name) AS name FROM users ORDER BY first_name`)
    : []);
});

reports.get('/data', async (req, res) => { res.json(await buildReport(req.query, req.user)); });

reports.get('/file', async (req, res) => {
  const format = oneOf(req.query.format, ['pdf', 'xlsx', 'csv'], 'format');
  const report = await buildReport(req.query, req.user);
  const body = format === 'pdf' ? await toPdf(report) : format === 'xlsx' ? await toExcel(report) : toCsv(report);
  await audit(req.user.id, 'report-export', `${report.title} (${format})`);
  res.attachment(`NIBM-ISO-${report.type}-${day()}.${format}`).send(body);
});
