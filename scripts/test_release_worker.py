import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch
from pathlib import Path
import json
import release_worker as worker

class ReleaseTest(unittest.TestCase):
    def test_week_and_approval(self):
        with TemporaryDirectory() as work, patch.object(worker, 'latest') as latest:
            root = Path(work)
            (root/'queue').mkdir()
            calls = []
            tag, sha = 'v0.6.0', 'a'*40
            latest.return_value = (tag, sha, 'Release notes')
            now = 1800000000000
            def tick(action=None, result=0):
                if action:
                    (root/'queue/request').write_text(json.dumps(dict(
                        op='install', tag=tag, commit=sha, issued=now, id='b'*36) | action))
                worker.cycle(root, 'v0.5.0', now, lambda t,s: calls.append((t,s)) or result)
                return json.loads((root/'state.json').read_text())['phase']
            self.assertEqual(tick(),'idle')
            now += worker.WEEK-1
            tick()
            self.assertEqual(latest.call_count,1)
            now += 1
            tick()
            self.assertEqual(latest.call_count,2)
            tick({'op':'check'})
            self.assertEqual(latest.call_count,3)
            tick({'issued':now-200000})
            self.assertEqual(tick({'commit':'0'*40}),'blocked')
            self.assertEqual(calls,[])
            tick({'op':'check'})
            self.assertEqual(tick({'tag':tag},20),'restored')
            self.assertEqual(len(calls),1)
            tick({'op':'check'})
            self.assertEqual(tick({'tag':tag}),'installed')
            self.assertEqual(len(calls),2)

    def test_release_origin(self):
        with patch.object(worker,'fetch') as api:
            for bad in ['v1.2.3-rc','v1.02.3','latest','v2.1.3/']:
                with self.assertRaises(ValueError):
                    worker.version(bad)
            api.return_value=dict(tag_name='v1.0.0',draft=False,prerelease=True,html_url=worker.LINK+'v1.0.0')
            with self.assertRaises(ValueError):
                worker.latest()
            api.return_value.update(prerelease=False,html_url='https://example.test/')
            with self.assertRaises(ValueError):
                worker.latest()

if __name__=='__main__':
    unittest.main()
