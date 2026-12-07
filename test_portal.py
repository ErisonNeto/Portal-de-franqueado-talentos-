import json
import unittest
from unittest.mock import patch
from fastapi import HTTPException
import main

class TestMunicipios(unittest.TestCase):
    def setUp(self):
        self.pa = {"uf":"PA","id":"1501402","nome":"Belém"}
        self.ap = {"uf":"AP","id":"1600303","nome":"Macapá"}
        self.to = {"uf":"TO","id":"1721000","nome":"Palmas"}
        self.catalog = {"PA":[self.pa],"AP":[self.ap],"TO":[self.to]}
    @patch("main.ibge_municipios")
    def test_um_estado(self, ibge):
        ibge.side_effect = self.catalog.__getitem__
        self.assertEqual(main.check_cities(json.dumps([self.pa])), [self.pa])
    @patch("main.ibge_municipios")
    def test_preserva_tres_estados_e_ordem(self, ibge):
        ibge.side_effect = self.catalog.__getitem__
        self.assertEqual(main.check_cities(json.dumps([self.pa,self.ap,self.to])), [self.pa,self.ap,self.to])
        self.assertEqual(ibge.call_count, 3)
    @patch("main.ibge_municipios")
    def test_remove_duplicados(self, ibge):
        ibge.side_effect = self.catalog.__getitem__
        self.assertEqual(main.check_cities(json.dumps([self.pa,self.ap,self.pa])), [self.pa,self.ap])
    def test_rejeita_estado_invalido(self):
        with self.assertRaises(HTTPException):
            main.check_cities(json.dumps([{**self.pa,"uf":"XX"}]))
    def test_rejeita_codigo_de_outra_uf(self):
        with self.assertRaises(HTTPException):
            main.check_cities(json.dumps([{**self.pa,"uf":"AP"}]))
    @patch("main.ibge_municipios")
    def test_rejeita_municipio_inexistente(self, ibge):
        ibge.side_effect = self.catalog.__getitem__
        with self.assertRaises(HTTPException):
            main.check_cities(json.dumps([{"uf":"PA","id":"1599999","nome":"Inválido"}]))

if __name__ == "__main__":
    unittest.main()
