#!/usr/bin/env node
/* =========================================================================
   J.O.I ACADEMY — CURRICULUM & SUBJECT CATALOG SYNC
   Upserts all 15 degree programs' exact 4-year curriculum subjects and units
   from registration-curriculum.json into Supabase tblSubjectCatalog.
   ========================================================================= */

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const CURRICULUM = require('./registration-curriculum.json');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in J.O.I/.env.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function main() {
  const { data: courses, error: courseErr } = await supabase
    .from('tblCourseList')
    .select('*')
    .order('lngCourseID');
  if (courseErr) throw courseErr;

  const courseByCode = new Map(courses.map((c) => [String(c.strCourseCode || '').toUpperCase(), c]));
  const rowsToUpsert = [];
  let programsSynced = 0;

  for (const [courseCode, prog] of Object.entries(CURRICULUM)) {
    const course = courseByCode.get(courseCode.toUpperCase());
    if (!course) {
      console.warn(`[WARN] Course ${courseCode} not found in tblCourseList; skipping.`);
      continue;
    }
    programsSynced += 1;

    // Update course description to exact canonical name
    const updates = { strCourseDescription: prog.name };
    if (courseCode === 'BSARCH' && prog.durationNote) {
      updates.memNotes = prog.durationNote;
    }
    const { error: updErr } = await supabase
      .from('tblCourseList')
      .update(updates)
      .eq('lngCourseID', course.lngCourseID);
    if (updErr) throw updErr;

    for (const [termKey, term] of Object.entries(prog.terms || {})) {
      const [yearStr, semStr] = termKey.split('-');
      const unitSum = term.subjects.reduce((sum, s) => sum + Number(s.units || 0), 0);
      if (unitSum !== Number(term.units)) {
        throw new Error(`Unit sum mismatch for ${courseCode} ${termKey}: sum=${unitSum}, expected=${term.units}`);
      }
      term.subjects.forEach((subject, idx) => {
        const code = `${courseCode}-${yearStr}${semStr}-${String(idx + 1).padStart(2, '0')}`;
        rowsToUpsert.push({
          lngCourseID: course.lngCourseID,
          strSubjectCode: code,
          strSubjectTitle: subject.name,
          intDefaultUnits: Number(subject.units),
          strPrerequisiteCode: 'NONE',
          ysnActive: 1
        });
      });
    }
  }

  // Upsert in batches of 100
  let upserted = 0;
  for (let i = 0; i < rowsToUpsert.length; i += 100) {
    const batch = rowsToUpsert.slice(i, i + 100);
    const { error } = await supabase
      .from('tblSubjectCatalog')
      .upsert(batch, { onConflict: 'strSubjectCode' });
    if (error) throw new Error(`tblSubjectCatalog upsert failed at batch ${i}: ${error.message}`);
    upserted += batch.length;
  }

  console.log(`Synced ${programsSynced} programs and upserted ${upserted} curriculum subjects into tblSubjectCatalog.`);
}

main().catch((err) => {
  console.error('Curriculum sync failed:', err.message || err);
  process.exit(1);
});
