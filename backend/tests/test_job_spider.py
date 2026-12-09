import asyncio
import contextlib
import io
import unittest
from scrapy.http import HtmlResponse
from job_aggregator.spiders.job_spider import JobSpider

class TestJobSpider(unittest.TestCase):

    def test_parse_tecnoempleo_offer(self):
        # 1. Crear el spider
        spider = JobSpider()

        # 2. HTML ficticio que imita la estructura de Tecnoempleo
        html_content = """
        <html>
            <body>
                <div class="row fs--15">
                    <div>
                        <h3>
                            <a href="/ofertas-trabajo/desarrollador-python/rf-123">Desarrollador Python</a>
                        </h3>
                        <div>
                            <a class="text-primary" href="/empresa/acme">Acme Corporation</a>
                            <span class="float-end">Madrid, España</span>
                        </div>
                    </div>
                </div>
                <div class="row fs--15">
                    <div>
                        <h3>
                            <a href="/ofertas-trabajo/react-frontend/rf-456">React Developer</a>
                        </h3>
                        <div>
                            <a class="text-primary" href="/empresa/beta">Beta Tech</a>
                            <!-- Sin span.float-end para probar el fallback de ubicación -->
                        </div>
                    </div>
                </div>
            </body>
        </html>
        """

        # 3. Crear el objeto HtmlResponse de Scrapy
        response = HtmlResponse(
            url="https://www.tecnoempleo.com/ofertas-trabajo/informatica-telecomunicaciones",
            body=html_content.encode('utf-8'),
            encoding='utf-8'
        )

        # 4. Parsear
        results = list(spider.parse(response))

        # 5. Comprobaciones
        self.assertEqual(len(results), 2)

        # Primera oferta (completa)
        self.assertEqual(results[0]['title'], 'Desarrollador Python')
        self.assertEqual(results[0]['company'], 'Acme Corporation')
        self.assertEqual(results[0]['location'], 'Madrid, España')
        self.assertEqual(results[0]['url_source'], 'https://www.tecnoempleo.com/ofertas-trabajo/desarrollador-python/rf-123')
        self.assertEqual(results[0]['sector_slug'], 'informatica-tecnologia')
        self.assertTrue(results[0]['description_snippet'].startswith('[Fuente: Tecnoempleo] '))
        self.assertLessEqual(len(results[0]['description_snippet']), 240)

        # Segunda oferta (sin ubicación explícita -> fallback "España")
        self.assertEqual(results[1]['title'], 'React Developer')
        self.assertEqual(results[1]['company'], 'Beta Tech')
        self.assertEqual(results[1]['location'], 'España')
        self.assertEqual(results[1]['url_source'], 'https://www.tecnoempleo.com/ofertas-trabajo/react-frontend/rf-456')

    def test_start_async_yields_requests_and_closed_prints_raw_count(self):
        spider = JobSpider()

        async def _collect():
            return [req async for req in spider.start()]

        reqs = asyncio.run(_collect())
        self.assertGreaterEqual(len(reqs), 1)
        self.assertIn("tecnoempleo.com/ofertas-trabajo/informatica-telecomunicaciones?pagina=1", reqs[0].url)

        spider._raw_items_count = 2
        spider._http_statuses = [200, 200]
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            spider.closed("finished")
        out = buf.getvalue()
        self.assertIn("TECNOEMPLEO_RAW_COUNT=2", out)
        self.assertIn("TECNOEMPLEO_HTTP_STATUS=200,200", out)
        self.assertIn("TECNOEMPLEO_FINISH_REASON=finished", out)
        self.assertIs(JobSpider.custom_settings.get("REMOTE_CONTROL_ENABLED"), False)

if __name__ == '__main__':
    unittest.main()
