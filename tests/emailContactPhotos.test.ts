import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  extractContactPhotos,
  isAllowedContactPhotoUrl,
} from '../src/modules/email/core/emailContactPhotos/emailContactPhotos'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
} from '../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'

test('isAllowedContactPhotoUrl accepts only HTTPS Google image hosts', () => {
  assert.equal(
    isAllowedContactPhotoUrl({
      url: 'https://lh3.googleusercontent.com/cm/abc123=s100',
    }).allowed,
    true,
  )
  assert.equal(
    isAllowedContactPhotoUrl({
      url: 'https://lh5.ggpht.com/photo/xyz',
    }).allowed,
    true,
  )
  assert.equal(
    isAllowedContactPhotoUrl({
      url: 'http://lh3.googleusercontent.com/cm/abc123',
    }).allowed,
    false,
  )
  assert.equal(
    isAllowedContactPhotoUrl({
      url: 'https://evil.example.com/googleusercontent.com/avatar.png',
    }).allowed,
    false,
  )
  assert.equal(isAllowedContactPhotoUrl({ url: 'not-a-url' }).allowed, false)
})

test('extractContactPhotos prefers primary non-default photos and keeps first email hits', () => {
  const { photos } = extractContactPhotos({
    people: [
      {
        emailAddresses: [
          { value: 'Hayle@Example.com' },
          { value: 'hayle.alt@example.com' },
        ],
        photos: [
          { url: 'https://lh3.googleusercontent.com/default-avatar', default: true },
          { url: 'https://lh3.googleusercontent.com/secondary-photo' },
          {
            url: 'https://lh3.googleusercontent.com/primary-photo',
            metadata: { primary: true },
          },
        ],
      },
      {
        emailAddresses: [{ value: 'default-only@example.com' }],
        photos: [
          { url: 'https://lh3.googleusercontent.com/only-default', default: true },
        ],
      },
      {
        emailAddresses: [{ value: 'hayle@example.com' }],
        photos: [{ url: 'https://lh3.googleusercontent.com/later-other-contact' }],
      },
      {
        emailAddresses: [{ value: 'untrusted@example.com' }],
        photos: [{ url: 'https://example.com/photo.jpg' }],
      },
    ],
  })

  assert.equal(
    photos.get('hayle@example.com'),
    'https://lh3.googleusercontent.com/primary-photo',
  )
  assert.equal(
    photos.get('hayle.alt@example.com'),
    'https://lh3.googleusercontent.com/primary-photo',
  )
  assert.equal(photos.has('default-only@example.com'), false)
  assert.equal(photos.has('untrusted@example.com'), false)
})

test('phone API allowlist exposes contact photo endpoints only on personal scope', () => {
  assert.equal(
    isPhoneApiRequestAllowed({ method: 'GET', pathname: '/api/email/contact-photos' })
      .allowed,
    false,
  )
  assert.equal(
    isPhoneApiRequestAllowed({ method: 'GET', pathname: '/api/email/contact-photo' })
      .allowed,
    false,
  )
  assert.equal(
    isPersonalPhoneApiRequestAllowed({
      method: 'GET',
      pathname: '/api/email/contact-photos',
    }).allowed,
    true,
  )
  assert.equal(
    isPersonalPhoneApiRequestAllowed({
      method: 'GET',
      pathname: '/api/email/contact-photo',
    }).allowed,
    true,
  )
  assert.equal(
    isPersonalPhoneApiRequestAllowed({
      method: 'POST',
      pathname: '/api/email/contact-photo',
    }).allowed,
    false,
  )
})
