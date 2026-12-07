import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAmazonBookUrl,
  getCourseraUrl,
  getDomestikaUrl,
  getLinkedinLearningUrl,
  getUdemyUrl,
} from '../lib/affiliates';

test('getCourseraUrl usa fallback oficial válido cuando no hay ID o es placeholder', () => {
  const prevId = process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID;
  const prevCamp = process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN;
  const prevProg = process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM;
  try {
    delete process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID;
    delete process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN;
    delete process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM;
    assert.equal(getCourseraUrl('react-advanced'), 'https://www.coursera.org/professional-certificates');

    process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID = 'TU_AFFILIATE_ID_COURSERA';
    process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN = '1164968';
    process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM = '14726';
    assert.equal(getCourseraUrl('aws-cert'), 'https://www.coursera.org/professional-certificates');

    process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID = '123456';
    assert.equal(
      getCourseraUrl('react-advanced'),
      'https://coursera.pxf.io/c/123456/1164968/14726?subid=react-advanced'
    );
  } finally {
    if (prevId === undefined) delete process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID;
    else process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID = prevId;
    if (prevCamp === undefined) delete process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN;
    else process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN = prevCamp;
    if (prevProg === undefined) delete process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM;
    else process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM = prevProg;
  }
});

test('getLinkedinLearningUrl y getDomestikaUrl usan fallbacks válidos sin 404', () => {
  const prevLi = process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID;
  const prevLiCamp = process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN;
  const prevLiProg = process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM;
  const prevDom = process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL;
  try {
    delete process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID;
    delete process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN;
    delete process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM;
    delete process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL;

    assert.equal(getLinkedinLearningUrl(), 'https://www.linkedin.com/learning/');
    assert.equal(
      getDomestikaUrl('domestika-tech'),
      'https://www.domestika.org/es/courses/area/26-diseno-web-y-apps'
    );

    process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID = '98765';
    process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN = '1164968';
    process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM = '14726';
    assert.equal(
      getLinkedinLearningUrl('li-banner'),
      'https://linkedin-learning.pxf.io/c/98765/1164968/14726?subid=li-banner'
    );

    process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL = 'https://domestika.sjv.io/c/99999/1164968/14726';
    assert.equal(
      getDomestikaUrl('domestika-tech'),
      'https://domestika.sjv.io/c/99999/1164968/14726?subid=domestika-tech'
    );
  } finally {
    if (prevLi === undefined) delete process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID;
    else process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID = prevLi;
    if (prevLiCamp === undefined) delete process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN;
    else process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN = prevLiCamp;
    if (prevLiProg === undefined) delete process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM;
    else process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM = prevLiProg;
    if (prevDom === undefined) delete process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL;
    else process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL = prevDom;
  }
});

test('getUdemyUrl usa ulp= y subId1= sin parámetros redirect rotos', () => {
  const out = getUdemyUrl('https://www.udemy.com/course/rust-programming/', 'rust-lang');
  const parsed = new URL(out);
  assert.equal(parsed.origin, 'https://trk.udemy.com');
  assert.equal(parsed.searchParams.get('subId1'), 'rust-lang');
  assert.equal(parsed.searchParams.get('ulp'), 'https://www.udemy.com/course/rust-programming/');
  assert.equal(parsed.searchParams.get('redirect'), null);
});

test('getAmazonBookUrl nunca emite TU_AMAZON_TAG', () => {
  const prev = process.env.NEXT_PUBLIC_AMAZON_TAG;
  try {
    process.env.NEXT_PUBLIC_AMAZON_TAG = 'TU_AMAZON_TAG';
    assert.equal(getAmazonBookUrl('8441532109'), 'https://www.amazon.es/dp/8441532109?tag=portalit0e-21');
    process.env.NEXT_PUBLIC_AMAZON_TAG = 'mitag-21';
    assert.equal(getAmazonBookUrl('8441532109'), 'https://www.amazon.es/dp/8441532109?tag=mitag-21');
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_AMAZON_TAG;
    else process.env.NEXT_PUBLIC_AMAZON_TAG = prev;
  }
});
