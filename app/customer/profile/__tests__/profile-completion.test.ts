import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../page.tsx');
const sections = read('../../../../components/profile/profile-sections.tsx');
const kycPage = read('../../kyc/page.tsx');

describe('one profile page for every customer', () => {
  it('has a single title and no separate wizard', () => {
    expect(page.match(/<CustomerPageTitle/g)).toHaveLength(1);
    expect(page).toContain('<ProfileSections key={currentUser.id} continuation={continuation} />');
    expect(page).not.toContain('wizard-progress');
    expect(sections).not.toContain('SavedTravellers');
  });

  it('reuses the shared schemas, location fields and photo picker', () => {
    expect(sections).toContain('identitySchema.safeParse');
    expect(sections).toContain('bioSchema.safeParse');
    expect(sections).toContain('<ProfileLocationFields');
    expect(sections).toContain('<ProfilePhotoPicker');
    expect(sections).toContain('uploadProfileAvatar(avatarFile)');
  });

  it('keeps KYC independent of the profile steps', () => {
    expect(kycPage).toContain('title={tCustomer("ui.profileSections.identityVerification")}');
    expect(kycPage).toContain('verificationFacts?.kycStatus');
    expect(kycPage).not.toContain('isProfileComplete');
    expect(kycPage).not.toContain('<BackLink');
  });
});
