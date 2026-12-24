import unittest
from unittest.mock import patch, MagicMock
from scraper_infoempleo import scrape_stratos

class TestStratosScraper(unittest.TestCase):

    @patch('scraper_infoempleo.ScraperHttpClient.get')
    @patch('scraper_infoempleo.is_scraping_allowed', return_value=True)
    @patch('psycopg2.connect')
    def test_scrape_stratos(self, mock_db_connect, _mock_tdm, mock_get):
        # Mock HTML response from Stratos
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.headers = {}
        mock_response.text = """
        <table>
            <tr>
                <td>Logo</td>
                <td><a href="/trabajo?job=123">Software Architect</a></td>
                <td>Barcelona, España</td>
                <td>Google</td>
            </tr>
            <tr>
                <td>Logo</td>
                <td><a href="/trabajo?job=456">React Dev</a></td>
                <td>Remote</td>
                <td>Facebook</td>
            </tr>
        </table>
        """
        mock_get.return_value = mock_response

        # Mock database connection and cursor
        mock_conn = MagicMock()
        mock_cursor = MagicMock()
        
        mock_cursor.fetchall.return_value = []
        mock_cursor.fetchone.return_value = None
        mock_conn.cursor.return_value = mock_cursor
        mock_db_connect.return_value = mock_conn

        with patch('scraper_infoempleo.print') as mock_print:
            report = scrape_stratos()
            
            # Verificar que se encontraron 2 ofertas
            mock_print.assert_any_call("🔍 Stratos: Encontradas 2 ofertas.")
            # Verificar que se insertaron 2 nuevas
            mock_print.assert_any_call("✅ Stratos: Guardadas 2 nuevas.")

        self.assertEqual(report["count"], 2)
        self.assertEqual(report["saved"], 2)
        self.assertEqual(report["status"], "ok")
        self.assertIsNone(report["error"])
        insert_calls = [c for c in mock_cursor.execute.call_args_list if "INSERT INTO jobs" in c[0][0]]
        self.assertEqual(len(insert_calls), 2)

if __name__ == '__main__':
    unittest.main()
