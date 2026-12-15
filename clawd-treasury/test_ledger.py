import concurrent.futures
import multiprocessing
import tempfile
import unittest
from pathlib import Path
from ledger import reserve

SLOT = "github:123:pr:42:reward"
A = "a" * 64
B = "b" * 64

def attempt(args):
    path, value = args
    return reserve(path, SLOT, value)

class ReservationTests(unittest.TestCase):
    def test_persistence_and_conflict(self):
        with tempfile.TemporaryDirectory() as d:
            db = Path(d) / "rewards.sqlite"
            self.assertEqual(reserve(db,SLOT,A),"RESERVED_FOR_REVIEW")
            self.assertEqual(reserve(db,SLOT,A),"ALREADY_RESERVED")
            self.assertEqual(reserve(db,SLOT,B),"CONFLICT")
            self.assertEqual(reserve(db,"github:123:pr:43:reward",B),"RESERVED_FOR_REVIEW")
            self.assertEqual(reserve(db,SLOT,A),"ALREADY_RESERVED")

    def test_concurrent_processes(self):
        with tempfile.TemporaryDirectory() as d:
            db=Path(d)/"rewards.sqlite"
            values=[A,B]*8
            with concurrent.futures.ProcessPoolExecutor(max_workers=4,mp_context=multiprocessing.get_context("spawn")) as pool:
                results=list(pool.map(attempt,[(db,v) for v in values]))
            self.assertEqual(results.count("RESERVED_FOR_REVIEW"),1)
            self.assertEqual(results.count("ALREADY_RESERVED"),7)
            self.assertEqual(results.count("CONFLICT"),8)

    def test_reject_invalid_input(self):
        with tempfile.TemporaryDirectory() as d:
            db=Path(d)/"rewards.sqlite"
            for slot,digest in [("other",A),(SLOT,"not-a-digest"),(SLOT,A+"\n")]:
                with self.assertRaises(ValueError):
                    reserve(db,slot,digest)

if __name__=="__main__":
    unittest.main()
