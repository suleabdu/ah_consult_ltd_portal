// Exam Portal: page wiring, question template, and the appearance settings
// that every profile uses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync('frontend/exams.html', 'utf8');
const vercel = JSON.parse(readFileSync('frontend/vercel.json', 'utf8'));
assert.ok(vercel.rewrites.some((r) => r.source === '/exams' && r.destination === '/exams.html'), '/exams is a clean URL');
assert.match(html, /<main[^>]+data-no-suggest/, 'AI suggestions are switched off while candidates sit an exam');
assert.match(html, /js\/pages\/exams\.js/);
const page = readFileSync('frontend/js/pages/exams.js', 'utf8');
assert.match(page, /functions\/v1\/exam-portal/, 'candidates go through the exam-portal function only');
assert.doesNotMatch(page, /\.from\(['"]portal_exam/, 'the candidate page never reads exam tables directly');
assert.match(page, /submit\(true\)/, 'the exam is submitted automatically when time runs out');

// Template columns stay in step with the importer.
const csv = readFileSync('frontend/templates/AHCT_Exam_Questions_Template.csv', 'utf8').replace(/^﻿/, '');
assert.equal(csv.split(/\r?\n/)[0], 'Question,Type,Options,Correct,Marks,Required,Topic,Difficulty');
const manager = readFileSync('frontend/js/exam-manager.js', 'utf8');
for (const name of ['"question"', '"type"', '"options"', '"correct"', '"marks"', '"topic"', '"difficulty"']) assert.ok(manager.includes(name), 'importer reads column ' + name);
assert.ok(manager.includes('templates/AHCT_Exam_Questions_Template.xlsx') && manager.includes('templates/AHCT_Exam_Questions_Template.csv'), 'tutors can download both templates');
for (const view of ['frontend/js/pages/tutor.js', 'frontend/js/pages/admin-dashboard.js']) assert.ok(readFileSync(view, 'utf8').includes('AHExamManager.mount'), view + ' mounts the exam manager');
console.log('PASS Exam Portal page, template and dashboards are wired');

// Appearance: saved choices are applied before paint and the header control is added.
const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><header class="top"><button id="so">Sign out</button></header></body></html>', { url: 'https://portal.example.test/tutor', runScripts: 'outside-only' });
const w = dom.window;
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: 'dark', text: 'lg', accent: 'javascript:alert(1)' } }));
w.eval(readFileSync('frontend/js/appearance.js', 'utf8'));
if (w.document.readyState === 'loading') await new Promise((r) => w.document.addEventListener('DOMContentLoaded', r));
const root = w.document.documentElement;
assert.equal(root.getAttribute('data-ah-theme'), 'dark');
assert.equal(root.getAttribute('data-ah-text'), 'lg');
assert.equal(root.getAttribute('data-ah-accent'), 'brand', 'unknown values fall back to defaults');
const button = w.document.querySelector('header.top [data-ah-appearance]');
assert.ok(button && button.nextElementSibling.id === 'so', 'Appearance sits beside Sign out');
button.click();
const dialog = w.document.querySelector('.ah-ap-dialog');
assert.ok(dialog && dialog.querySelector('input[name="ah-ap-theme"][value="dark"]').checked);
const light = dialog.querySelector('input[name="ah-ap-theme"][value="light"]'); light.checked = true; light.dispatchEvent(new w.Event('change', { bubbles: true }));
assert.equal(root.getAttribute('data-ah-theme'), 'light');
assert.equal(JSON.parse(w.localStorage.getItem('ahct_appearance')).v.theme, 'light');

const pub = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'https://portal.example.test/index.html', runScripts: 'outside-only' });
pub.window.matchMedia = () => ({ matches: true, addEventListener() {} });
pub.window.localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: 'dark', text: 'xl' } }));
pub.window.eval(readFileSync('frontend/js/appearance.js', 'utf8'));
if (pub.window.document.readyState === 'loading') await new Promise((r) => pub.window.document.addEventListener('DOMContentLoaded', r));
assert.equal(pub.window.document.documentElement.getAttribute('data-ah-theme'), null, 'the public website keeps its brand look');
assert.equal(pub.window.document.documentElement.getAttribute('data-ah-text'), 'xl', 'text size still applies on public pages');
assert.equal(pub.window.document.querySelector('[data-ah-appearance]'), null);
for (const f of ['portal.html', 'tutor.html', 'admin-dashboard.html', 'hr-dashboard.html', 'exams.html', 'apply.html'])
  assert.match(readFileSync('frontend/' + f, 'utf8'), /<head>[\s\S]*js\/appearance\.js[\s\S]*<\/head>/, f + ' applies appearance in <head>');
console.log('PASS Appearance settings apply on every profile and stay off the public brand pages');
