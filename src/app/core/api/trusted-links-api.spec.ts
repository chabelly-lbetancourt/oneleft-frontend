import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '@env/environment';
import { TrustedLink } from '@shared/model/trusted-link';
import { TrustedLinksApi } from './trusted-links-api';

describe('TrustedLinksApi', () => {
  const links = `${environment.apiUrl}/api/v1/plans/p1/trusted-links`;
  const link: TrustedLink = {
    id: 'l1',
    planId: 'p1',
    createdAt: '2026-11-25T17:00:00Z',
    expiresAt: '2026-11-25T21:00:00Z',
  };
  let api: TrustedLinksApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(TrustedLinksApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should create a link of the plan and give its address', () => {
    let url = '';
    api.create('p1').subscribe((created) => (url = created.url));

    const request = http.expectOne({ method: 'POST', url: links });
    expect(request.request.body).toBeNull();
    request.flush({ ...link, url: 'https://oneleft.test/trusted/secret', token: 'secret' });
    expect(url).toBe('https://oneleft.test/trusted/secret');
  });

  it('should give my links in force, and none when the answer has no list', () => {
    const answers: TrustedLink[][] = [];
    api.mine('p1').subscribe((items) => answers.push(items));
    http.expectOne({ method: 'GET', url: links }).flush({ items: [link] });
    api.mine('p1').subscribe((items) => answers.push(items));
    http.expectOne({ method: 'GET', url: links }).flush({});

    expect(answers).toEqual([[link], []]);
  });

  it('should revoke a link of mine', () => {
    api.revoke('p1', 'l1').subscribe();

    http.expectOne({ method: 'DELETE', url: `${links}/l1` }).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
  });

  it('should read the plan of a link from the public address, with the secret encoded', () => {
    api.plan('a/b').subscribe();

    const request = http.expectOne(`${environment.apiUrl}/api/v1/public/plans/trusted-links/a%2Fb`);
    expect(request.request.method).toBe('GET');
    request.flush({});
  });
});
