import json
import unittest
from unittest.mock import patch
from fastapi import HTTPException
import main

class TestMunicipios(unittest.TestCase):
    def setUp(self):
        self.pa = {"uf":"PA","id":"1501402","nome":"Belém"}
        self.ap = {"uf":"AP","id":"1600303","nome":"Macapá"}
    @patch("main.ibge_municipios")
    def test_um_estado(self, ibge):
        ibge.return_value = [self.pa]
        self.assertEqual(main.check_cities(json.dumps([self.pa]), "PA"), [self.pa])
    def test_rejeita_estados_diferentes(self):
        with self.assertRaises(HTTPException) as error:
            main.check_cities(json.dumps([self.pa,self.ap]), "PA")
        self.assertEqual(error.exception.status_code, 422)
    def test_rejeita_estado_invalido(self):
        with self.assertRaises(HTTPException):
            main.check_cities(json.dumps([self.pa]), "XX")
    @patch("main.ibge_municipios")
    def test_rejeita_municipio_inexistente(self, ibge):
        ibge.return_value = [self.pa]
        with self.assertRaises(HTTPException):
            main.check_cities(json.dumps([{"uf":"PA","id":"1599999","nome":"Inválido"}]), "PA")

if __name__ == "__main__":
    unittest.main()
