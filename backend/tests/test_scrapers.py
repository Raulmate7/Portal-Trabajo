import unittest
from unittest.mock import patch, MagicMock

# Importamos los scrapers
from scrapers.wwr import get_wwr_jobs
from scrapers.remotive import get_remotive_jobs
from scrapers.jobfluent import get_jobfluent_jobs
from scrapers.remoteok import get_remoteok_jobs
from scrapers.workingnomads import get_workingnomads_jobs
from scrapers.himalayas import get_himalayas_jobs
from scrapers.pythonorg import get_pythonorg_jobs

class TestScrapers(unittest.TestCase):

    @patch('scrapers.wwr.safe_http_get')
    @patch('scrapers.wwr.is_scraping_allowed', return_value=True)
    def test_get_wwr_jobs(self, _mock_tdm, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.content = b"""
        <rss>
            <channel>
                <item>
                    <title>Google: Software Engineer</title>
                    <link>https://weworkremotely.com/jobs/1</link>
                    <description>&lt;p&gt;Looking for a React developer&lt;/p&gt;</description>
                </item>
            </channel>
        </rss>
        """
        mock_get.return_value = mock_response

        jobs = get_wwr_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'Software Engineer')
        self.assertEqual(jobs[0]['company'], 'Google')
        self.assertEqual(jobs[0]['url_source'], 'https://weworkremotely.com/jobs/1')

    @patch('scrapers.remotive.safe_http_get')
    @patch('scrapers.remotive.is_scraping_allowed', return_value=True)
    def test_get_remotive_jobs(self, _mock_tdm, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.json.return_value = {
            "jobs": [
                {
                    "title": "Backend Engineer",
                    "company_name": "Stripe",
                    "candidate_required_location": "Spain",
                    "url": "https://remotive.com/jobs/2",
                    "description": "<p>Python backend role</p>",
                    "salary": "50k"
                }
            ]
        }
        mock_get.return_value = mock_response

        jobs = get_remotive_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'Backend Engineer')
        self.assertEqual(jobs[0]['company'], 'Stripe')
        self.assertEqual(jobs[0]['location'], 'Spain')
        self.assertEqual(jobs[0]['url_source'], 'https://remotive.com/jobs/2')

    @patch('scrapers.jobfluent.safe_http_get')
    @patch('scrapers.jobfluent.is_safe_public_url', return_value=True)
    @patch('scrapers.jobfluent.is_scraping_allowed', return_value=True)
    def test_get_jobfluent_jobs(self, _mock_tdm, _mock_ssrf, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.text = """
        <div class="offer-body">
            <h3><a href="/es/empleo/1">Frontend Developer</a></h3>
            <h4>Acme Corp</h4>
            <span class="location">Madrid</span>
        </div>
        """
        mock_get.return_value = mock_response

        jobs = get_jobfluent_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'Frontend Developer')
        self.assertEqual(jobs[0]['company'], 'Acme Corp')
        self.assertEqual(jobs[0]['location'], 'Madrid')
        self.assertEqual(jobs[0]['url_source'], 'https://www.jobfluent.com/es/empleo/1')

    @patch('scrapers.remoteok.is_scraping_allowed', return_value=True)
    @patch('scrapers.remoteok.safe_http_get')
    def test_get_remoteok_jobs(self, mock_get, _mock_tdm):
        from scrapers.remoteok import get_remoteok_jobs_report
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.json.return_value = [
            {"legal": "info"},
            {
                "position": "DevOps Engineer",
                "company": "GitLab",
                "location": "Spain, Madrid",
                "url": "/jobs/3",
                "description": "Devops role. Contact hr@example.com for info.",
                "salary_min": 60000
            },
            {
                "position": "US Staff Engineer",
                "company": "Acme US",
                "location": "US Only",
                "url": "https://remoteok.com/jobs/4",
                "description": "US role",
                "salary_min": 150000
            },
            {
                "position": "EU Backend Engineer",
                "company": "EuroCorp",
                "location": "Europe",
                "url": "https://remoteok.com/jobs/5",
                "description": "Europe wide role",
                "salary_min": 80000
            }
        ]
        mock_get.return_value = mock_response

        jobs = get_remoteok_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'DevOps Engineer')
        self.assertEqual(jobs[0]['company'], 'GitLab')
        self.assertEqual(jobs[0]['location'], 'Madrid')
        self.assertEqual(jobs[0]['url_source'], 'https://remoteok.com/jobs/3')
        self.assertTrue(jobs[0]['description_snippet'].startswith('[Fuente: Remote OK] '))
        self.assertLessEqual(len(jobs[0]['description_snippet']), 280)
        self.assertNotIn('hr@example.com', jobs[0]['description_snippet'])

        # Feed sano con 0 ofertas de España -> ok_filtered_empty (sin error)
        mock_response.json.return_value = [
            {"legal": "info"},
            {"position": "A", "company": "B", "location": "US Only", "url": "https://remoteok.com/jobs/6"},
            {"position": "C", "company": "D", "location": "Worldwide", "url": "https://remoteok.com/jobs/7"},
        ]
        report_empty_filter = get_remoteok_jobs_report()
        self.assertEqual(report_empty_filter['status'], 'ok_filtered_empty')
        self.assertEqual(report_empty_filter['raw_count'], 2)
        self.assertEqual(report_empty_filter['filtered_count'], 0)
        self.assertIsNone(report_empty_filter['error'])

        # Feed vacío -> error real
        mock_response.json.return_value = [{"legal": "info"}]
        report_bad_feed = get_remoteok_jobs_report()
        self.assertEqual(report_bad_feed['status'], 'error')
        self.assertEqual(report_bad_feed['error'], 'empty_or_invalid_feed')

        # TDM bloqueado -> blocked_tdm (sin error)
        with patch('scrapers.remoteok.is_scraping_allowed', return_value=False):
            report_tdm = get_remoteok_jobs_report()
        self.assertEqual(report_tdm['status'], 'blocked_tdm')
        self.assertIsNone(report_tdm['error'])

    @patch('scrapers.himalayas.safe_http_get')
    @patch('scrapers.himalayas.is_scraping_allowed', return_value=True)
    def test_get_himalayas_jobs(self, _mock_tdm, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.json.return_value = {
            "jobs": [
                {
                    "title": "Machine Learning Engineer",
                    "companyName": "OpenAI",
                    "locationRestrictions": ["US", "Europe"],
                    "applicationLink": "https://himalayas.app/jobs/4",
                    "description": "<p>ML engineer role</p>",
                    "minSalary": 120000,
                    "maxSalary": 180000,
                    "currency": "USD"
                }
            ]
        }
        mock_get.return_value = mock_response

        jobs = get_himalayas_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'Machine Learning Engineer')
        self.assertEqual(jobs[0]['company'], 'OpenAI')
        self.assertEqual(jobs[0]['location'], 'Remoto (US, Europe)')
        self.assertEqual(jobs[0]['url_source'], 'https://himalayas.app/jobs/4')

    @patch('scrapers.pythonorg.safe_http_get')
    @patch('scrapers.pythonorg.is_scraping_allowed', return_value=True)
    def test_get_pythonorg_jobs(self, _mock_tdm, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.content = b"""
        <rss>
            <channel>
                <item>
                    <title>Python Developer, Django LLC</title>
                    <link>https://python.org/jobs/5</link>
                    <description>Madrid, Spain\n&lt;p&gt;Django role&lt;/p&gt;</description>
                </item>
            </channel>
        </rss>
        """
        mock_get.return_value = mock_response

        jobs = get_pythonorg_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'Python Developer')
        self.assertEqual(jobs[0]['company'], 'Django LLC')
        self.assertEqual(jobs[0]['location'], 'Madrid, Spain')
        self.assertEqual(jobs[0]['url_source'], 'https://python.org/jobs/5')

    @patch('scrapers.workingnomads.safe_http_get')
    @patch('scrapers.workingnomads.is_scraping_allowed', return_value=True)
    def test_get_workingnomads_jobs(self, _mock_tdm, mock_get):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.status_code = 200
        mock_response.json.return_value = [
            {
                "category_name": "Development",
                "location": "Spain, Madrid",
                "title": "React Engineer",
                "company_name": "Vercel",
                "url": "https://workingnomads.com/jobs/6",
                "description": "React role"
            },
            {
                "category_name": "Design", # Se salta por categoría
                "location": "Spain",
                "title": "UI Designer",
                "company_name": "Vercel",
                "url": "https://workingnomads.com/jobs/7",
                "description": "Design role"
            }
        ]
        mock_get.return_value = mock_response

        jobs = get_workingnomads_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['title'], 'React Engineer')
        self.assertEqual(jobs[0]['company'], 'Vercel')
        self.assertEqual(jobs[0]['location'], 'España')
        self.assertEqual(jobs[0]['url_source'], 'https://workingnomads.com/jobs/6')

    def test_is_safe_scraper_url(self):
        from main import is_safe_scraper_url

        # URLs públicas seguras
        self.assertTrue(is_safe_scraper_url('https://weworkremotely.com/jobs/senior-dev'))
        self.assertTrue(is_safe_scraper_url('http://careers.google.com/jobs/123'))

        # Esquemas no seguros (XSS / inyección)
        self.assertFalse(is_safe_scraper_url('javascript:alert(1)'))
        self.assertFalse(is_safe_scraper_url('data:text/html,<script>evil()</script>'))
        self.assertFalse(is_safe_scraper_url('file:///etc/passwd'))
        self.assertFalse(is_safe_scraper_url('//evil.com/phishing'))

        # Destinos internos y SSRF (Loopback, privadas y metadatos)
        self.assertFalse(is_safe_scraper_url('http://localhost:3000/admin'))
        self.assertFalse(is_safe_scraper_url('http://127.0.0.1/admin'))
        self.assertFalse(is_safe_scraper_url('http://169.254.169.254/latest/meta-data/'))
        self.assertFalse(is_safe_scraper_url('http://10.0.0.1/internal'))
        self.assertFalse(is_safe_scraper_url('http://192.168.1.1/router'))
        self.assertFalse(is_safe_scraper_url('http://server.local/api'))

        # Caracteres de control CRLF
        self.assertFalse(is_safe_scraper_url('https://company.com/job\r\nLocation:evil.com'))

    @patch('logic.scraper_http.time.sleep')
    def test_scraper_http_client_retries_429_and_503_then_200(self, _mock_sleep):
        from scrapers import remotive, remoteok
        remotive._HTTP_CLIENT.consecutive_failures = 0
        remotive._HTTP_CLIENT.circuit_open_until = 0.0

        r429 = MagicMock(status_code=429, headers={})
        r503 = MagicMock(status_code=503, headers={})
        r200 = MagicMock(status_code=200, headers={})
        r200.json.return_value = {"jobs": []}

        with patch('scrapers.remotive.is_scraping_allowed', return_value=True), \
             patch('scrapers.remotive.safe_http_get', side_effect=[r429, r503, r200, r200, r200, r200]) as mock_get:
            jobs = get_remotive_jobs()
        self.assertEqual(jobs, [])
        self.assertEqual(mock_get.call_count, 6)

        # Propagar circuit_open en RemoteOK como status="error"
        remoteok._HTTP_CLIENT.circuit_open_until = 9999999999.0
        try:
            with patch('scrapers.remoteok.is_scraping_allowed', return_value=True):
                rep = remoteok.get_remoteok_jobs_report()
            self.assertEqual(rep['status'], 'error')
            self.assertIn('Circuit breaker', rep['error'] or '')
        finally:
            remoteok._HTTP_CLIENT.circuit_open_until = 0.0
            remoteok._HTTP_CLIENT.consecutive_failures = 0

if __name__ == '__main__':
    unittest.main()
