import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import urlopen

from server import RequestHandler


class BackendApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), RequestHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever)
        cls.thread.daemon = True
        cls.thread.start()
        cls.base_url = "http://127.0.0.1:{}".format(cls.server.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def get_json(self, path):
        with urlopen(self.base_url + path) as response:
            self.assertEqual(response.status, 200)
            self.assertIn("application/json", response.headers["Content-Type"])
            return json.loads(response.read().decode("utf-8"))

    def test_health_endpoint(self):
        self.assertEqual(self.get_json("/api/health"), {"status": "ok"})

    def test_members_endpoint(self):
        members = self.get_json("/api/members")
        self.assertEqual(len(members), 2)
        self.assertIn("student_id", members[0])

    def test_projects_endpoint(self):
        projects = self.get_json("/api/projects")
        self.assertEqual(len(projects), 3)
        self.assertTrue(all(project["actions"] for project in projects))

    def test_unknown_api_endpoint_returns_404(self):
        with self.assertRaises(HTTPError) as error:
            urlopen(self.base_url + "/api/missing")
        self.assertEqual(error.exception.code, 404)
        self.assertEqual(json.loads(error.exception.read().decode("utf-8"))["error"], "API endpoint not found")


if __name__ == "__main__":
    unittest.main()
